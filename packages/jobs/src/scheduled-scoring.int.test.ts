import { createLogger } from "@ardua/core";
import {
  aiUsage,
  applications,
  hiddenCompanies,
  hiddenJobListings,
  jobListings,
  matchBatches,
  matchBatchItems,
  matches,
  profiles,
  resumes,
  savedSearches,
  users,
  watchedCompanies,
} from "@ardua/core/schema";
import {
  createFakeAnthropic,
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  createUserWithSession,
  greenhouseJob,
  type BatchReply,
  type FakeAnthropic,
  type FakeClock,
  type FakeJobSources,
  type TestDatabase,
} from "@ardua/core/testing";
import { asc, desc, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runFetchJob } from "./fetch-run.ts";
import { runHourlyJob } from "./hourly.ts";

// Scoring ahead of time: batches sent by the fetch run and the hourly job, and collected by the
// hourly job. Anthropic's batches are faked.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RESUME = "Registered Nurse, Dayton General, 2021 to 2024\nBLS certified";
const WORDS = "We need a nurse for our ward. Current BLS certification required. ".repeat(5);

let testDb: TestDatabase;
let clock: FakeClock;
let sources: FakeJobSources;
let anthropic: FakeAnthropic;
let userId: string;

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
beforeEach(async () => {
  for (const table of [users, jobListings, watchedCompanies, aiUsage]) await testDb.db.delete(table);
  clock = createFakeClock(new Date("2026-12-11T06:17:00Z"));
  sources = createFakeJobSources();
  anthropic = createFakeAnthropic();
  userId = await newUser();
});

async function newUser({ kind = "real" as "real" | "demo" } = {}) {
  const expiresAt = kind === "demo" ? new Date(clock.now().getTime() + DAY_MS) : undefined;
  const { userId } = await createUserWithSession(testDb.db, clock, { kind, expiresAt });
  await testDb.db.insert(profiles).values({
    userId,
    homeCity: "Dayton",
    homeState: "OH",
    targetTitles: ["Registered Nurse"],
    level: "mid",
    workModes: ["remote", "hybrid", "on_site"],
    acceptablePlaces: ["Dayton, OH"],
    employmentTypes: ["full_time"],
    relatedRolesAllowed: false,
    updatedAt: clock.now(),
  });
  await testDb.db.insert(resumes).values({
    userId,
    fileName: "resume.pdf",
    fileType: "application/pdf",
    sizeBytes: 1,
    extractedText: RESUME,
    redactedText: RESUME,
    isPrimary: true,
    createdAt: clock.now(),
  });
  return userId;
}

// A Job Listing fetched earlier.
async function fetched(title: string, over: Partial<typeof jobListings.$inferInsert> = {}) {
  const [row] = await testDb.db
    .insert(jobListings)
    .values({
      title,
      companyName: "Miami Valley Health",
      locationText: "Dayton, OH",
      description: WORDS,
      postedAt: clock.now(),
      createdAt: clock.now(),
      ...over,
    })
    .returning({ id: jobListings.id });
  return row!.id;
}

const fetchRun = () =>
  runFetchJob({
    db: testDb.db,
    clock,
    fetcher: sources.fetcher,
    wait: async () => {},
    anthropic: anthropic.clients,
    logger: createLogger(() => {}),
  });
const hourly = (key: "with a key" | "without a key" = "with a key") =>
  runHourlyJob({
    db: testDb.db,
    clock,
    anthropic: key === "with a key" ? anthropic.clients : null,
    logger: createLogger(() => {}),
  });

const answer = (over: Record<string, unknown> = {}): { answer: unknown } => ({
  answer: {
    work: "target",
    location: "ok",
    locationQuote: "",
    contradictory: false,
    requirements: [
      {
        listingQuote: "Current BLS certification required",
        kind: "credential",
        mustHave: true,
        yearsRequired: null,
        pastJobs: [],
        evidenceQuote: "BLS certified",
        verdict: "met",
      },
    ],
    summary: "You're certified.",
    ...over,
  },
});
const always = (reply: BatchReply) => () => reply;

// The titles asked about in a batch, in order.
const askedIn = (batch = 0) =>
  (anthropic.batches[batch]?.requests ?? []).map(
    (r) => /Title: (.+)/.exec(String(r.params.messages[0]!.content))![1],
  );
const saved = () =>
  testDb.db
    .select({ title: jobListings.title, label: matches.label, scoredAt: matches.scoredAt })
    .from(matches)
    .innerJoin(jobListings, eq(jobListings.id, matches.jobListingId))
    .where(eq(matches.userId, userId))
    .orderBy(asc(jobListings.title));
const titles = async () => (await saved()).map((m) => m.title);
const ledger = () => testDb.db.select().from(aiUsage).orderBy(asc(aiUsage.at));

// Earlier spending this month.
const spent = (microUsd: number) =>
  testDb.db.insert(aiUsage).values({
    at: clock.now(),
    userId,
    accountKind: "real",
    purpose: "match",
    model: "claude-haiku-5-5",
    reservedCostMicroUsd: microUsd,
    actualCostMicroUsd: microUsd,
    status: "settled",
  });

describe("scoring what a fetch finds", () => {
  it("sends new Job Listings in a batch after the fetch, and the hourly job saves their Matches", async () => {
    await testDb.db
      .insert(watchedCompanies)
      .values({ provider: "greenhouse", board: "acme", companyName: "Acme" });
    const job = { title: "Registered Nurse", content: `<p>${WORDS}</p>`, location: { name: "Dayton, OH" } };
    sources.answer("acme", { json: { jobs: [greenhouseJob(1, job)] } });

    await fetchRun();

    expect(askedIn()).toEqual(["Registered Nurse"]);
    expect(anthropic.calls).toEqual([]);
    const [request] = anthropic.batches[0]!.requests;
    expect(request!.params).toMatchObject({ model: "claude-haiku-5-5", thinking: { type: "disabled" } });
    // The Primary Resume is in the part that's the same for each, which Anthropic caches.
    expect(request!.params.system).toMatchObject([
      { text: expect.stringContaining("Dayton General"), cache_control: { type: "ephemeral" } },
    ]);

    // Not ready yet.
    clock.advance(HOUR_MS);
    await hourly();
    expect(await saved()).toEqual([]);

    anthropic.batches[0]!.end(always(answer()));
    clock.advance(HOUR_MS);
    await hourly();
    expect(await saved()).toEqual([{ title: "Registered Nurse", label: "strong", scoredAt: clock.now() }]);
    expect(anthropic.batches).toHaveLength(1);
    await hourly();
    expect(anthropic.batches).toHaveLength(1);
  });

  it("pays half price, recorded as a batch", async () => {
    await fetched("Registered Nurse");
    await fetchRun();
    const [reserved] = await ledger();
    expect(reserved).toMatchObject({ status: "reserved", isBatch: true, userId, purpose: "match" });
    expect(reserved!.reservedCostMicroUsd).toBeGreaterThan(400);

    anthropic.batches[0]!.end(always(answer()));
    await hourly();
    // 3,000 tokens in at $0.10 a million and 1,000 out at $0.50, halved.
    expect(await ledger()).toMatchObject([{ status: "settled", actualCostMicroUsd: 400 }]);
  });

  it("checks quotes, asking once more for ones that aren't there", async () => {
    await fetched("Registered Nurse");
    await fetchRun();
    const made = answer();
    const [requirement] = (made.answer as { requirements: object[] }).requirements;
    anthropic.batches[0]!.end(
      always(answer({ requirements: [{ ...requirement, evidenceQuote: "Made up words" }] })),
    );
    anthropic.script({ answer: { quotes: [{ id: "0.evidence", quote: "BLS certified" }] } });
    await hourly();
    expect(anthropic.calls).toHaveLength(1);
    expect(await saved()).toMatchObject([{ label: "strong" }]);
  });

  it("asks nothing without a key", async () => {
    await fetched("Registered Nurse");
    await hourly("without a key");
    expect(anthropic.batches).toEqual([]);
  });
});

describe("what gets scored", () => {
  it("goes by target titles, Saved Searches and the Profile filters, newest first", async () => {
    const at = (hours: number) => ({ postedAt: new Date(clock.now().getTime() - hours * HOUR_MS) });
    await fetched("Registered Nurse II", at(3));
    await fetched("Nurses, Registered (Night)", at(2));
    await fetched("Phlebotomist", at(1));
    await fetched("Nurse Manager", at(1)); // not close to Registered Nurse
    await fetched("Welder", at(1));
    await fetched("Registered Nurse Intern", at(1)); // an internship
    await fetched("Registered Nurse (Tampa)", { ...at(1), locationText: "Tampa, FL", workMode: "on_site" });
    await fetched("Registered Nurse (bare)", { ...at(1), description: "Call us." });
    await fetched("Registered Nurse (closed)", { ...at(1), closedAt: clock.now() });
    await testDb.db.insert(savedSearches).values({
      userId,
      name: "Blood",
      keywords: "phlebotomist",
      places: [],
      workModes: [],
      createdAt: clock.now(),
    });

    await fetchRun();
    expect(askedIn()).toEqual(["Phlebotomist", "Nurses, Registered (Night)", "Registered Nurse II"]);
  });

  it("goes by the other Saved Searches when one takes too long to look through", async () => {
    const search = (name: string, keywords: string) =>
      testDb.db
        .insert(savedSearches)
        .values({ userId, name, keywords, places: [], workModes: [], createdAt: clock.now() });
    await search("Blood", "phlebotomist");
    // Words that can't be looked up in the index of words: each letter has an accent mark of its own,
    // which no letter is written with. Reading 30 long descriptions for them takes over 3 seconds.
    const marked = Array.from({ length: 66 }, (_, i) => `${"qxz"[i % 3]}\u0303`);
    await search("Slow", marked.join(","));
    const long = "We need a nurse for our ward. ".repeat(35_000);
    for (let i = 0; i < 30; i++) {
      await fetched(`Long Read ${i}`, { description: i === 0 ? `${long} ${marked[0]}` : long });
    }
    await fetched("Phlebotomist", { postedAt: new Date(clock.now().getTime() - HOUR_MS) });

    await fetchRun();
    expect(askedIn()).toEqual(["Phlebotomist"]);
  }, 60_000);

  it("leaves out hidden Job Listings and companies", async () => {
    const hidden = await fetched("Registered Nurse (hidden)");
    await fetched("Registered Nurse (hidden company)", { companyName: "Bad Hospital Inc" });
    await fetched("Registered Nurse");
    const at = { userId, hiddenAt: clock.now() };
    await testDb.db.insert(hiddenJobListings).values({ ...at, jobListingId: hidden });
    await testDb.db.insert(hiddenCompanies).values({ ...at, companyName: "Bad Hospital" });

    await fetchRun();
    expect(askedIn()).toEqual(["Registered Nurse"]);
  });

  it("leaves out Demo Accounts, disabled ones and ones without a Profile", async () => {
    await newUser({ kind: "demo" });
    await createUserWithSession(testDb.db, clock);
    await testDb.db.update(users).set({ disabled: true }).where(eq(users.id, userId));
    await fetched("Registered Nurse");

    await fetchRun();
    expect(anthropic.batches).toEqual([]);
  });

  it("stops at the User's AI limit, and scores the newest first once the month resets", async () => {
    const day = (n: number) => ({ postedAt: new Date(Date.UTC(2026, 11, n)) });
    for (const n of [7, 9, 6, 10, 8, 5]) await fetched(`Registered Nurse ${n}`, day(n));
    const newestFirst = [10, 9, 8, 7, 6, 5].map((n) => `Registered Nurse ${n}`);
    await spent(1_000_000 - 5_000);
    await fetchRun();
    const asked = askedIn().length;
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(6);
    expect(askedIn()).toEqual(newestFirst.slice(0, asked));
    anthropic.batches[0]!.end(always(answer()));
    await hourly();
    await spent(5_000);
    await fetchRun();
    expect(anthropic.batches).toHaveLength(1);

    clock.set(new Date("2027-01-01T06:17:00Z"));
    await fetchRun();
    expect(askedIn(1)).toEqual(newestFirst.slice(asked));
  });

  it("has at most 100 of a User's Job Listings in batches at once", async () => {
    for (let i = 0; i < 105; i++) {
      await fetched(`Registered Nurse ${i}`, { postedAt: new Date(clock.now().getTime() + i) });
    }
    await fetchRun();
    expect(askedIn(0)).toHaveLength(100);
    expect(askedIn(0)).not.toContain("Registered Nurse 4");
    expect(askedIn(0)).toContain("Registered Nurse 5");

    clock.advance(HOUR_MS);
    await fetchRun();
    expect(anthropic.batches).toHaveLength(1);

    anthropic.batches[0]!.end(always(answer()));
    await hourly();
    expect(askedIn(1).sort()).toEqual([0, 1, 2, 3, 4].map((i) => `Registered Nurse ${i}`));
  });

  it("keeps each User's Matches their own, in a batch each", async () => {
    const other = await newUser();
    await fetched("Registered Nurse");
    await fetchRun();
    expect(anthropic.batches).toHaveLength(2);
    anthropic.batches[0]!.end(always(answer()));
    anthropic.batches[1]!.end(always(answer({ work: "unrelated" })));
    await hourly();
    const rows = await testDb.db.select().from(matches).orderBy(desc(matches.label));
    expect(new Set(rows.map((m) => m.userId))).toEqual(new Set([userId, other]));
    expect(rows.map((m) => m.label)).toEqual(["unlikely", "strong"]);
  });
});

describe("scoring again", () => {
  // A Job Listing with a Match, scored just now.
  async function scored(title = "Registered Nurse") {
    const id = await fetched(title);
    await fetchRun();
    anthropic.batches.at(-1)!.end(always(answer()));
    await hourly();
    return id;
  }
  const outOfDate = () =>
    testDb.db.update(matches).set({ needsRescoring: true }).where(eq(matches.userId, userId));

  it("scores an out of date Match again", async () => {
    await scored();
    await outOfDate();
    clock.advance(HOUR_MS);
    await fetchRun();
    expect(anthropic.batches).toHaveLength(2);
    anthropic.batches[1]!.end(always(answer({ work: "unrelated" })));
    await hourly();
    expect(await saved()).toMatchObject([{ label: "unlikely" }]);
    await fetchRun();
    expect(anthropic.batches).toHaveLength(2);
  });

  it("scores one again a week after it was scored, if its wording has changed since", async () => {
    const id = await scored();
    clock.advance(DAY_MS);
    await testDb.db
      .update(jobListings)
      .set({ description: `${WORDS} Night shifts.`, wordingChangedAt: clock.now() })
      .where(eq(jobListings.id, id));
    await fetchRun();
    expect(anthropic.batches).toHaveLength(1);
    clock.advance(6 * DAY_MS + HOUR_MS);
    await fetchRun();
    expect(anthropic.batches).toHaveLength(2);
    anthropic.batches[1]!.end(always(answer()));
    await hourly();
    clock.advance(8 * DAY_MS);
    await fetchRun();
    expect(anthropic.batches).toHaveLength(2);
  });

  it("leaves alone the Match of an Application past Saved", async () => {
    const id = await scored();
    const [match] = await testDb.db.select().from(matches);
    await testDb.db.insert(applications).values({
      userId,
      jobListingId: id,
      stage: "applied",
      frozenAt: clock.now(),
      frozenMatch: match as never,
      createdAt: clock.now(),
      updatedAt: clock.now(),
    });
    await outOfDate();
    await fetchRun();
    expect(anthropic.batches).toHaveLength(1);
  });
});

describe("a batch that doesn't go to plan", () => {
  const status = async () =>
    (await testDb.db.select().from(matchBatchItems).orderBy(asc(matchBatchItems.at))).map((i) => i.status);

  it("has its newest 20 scored right away after 6 hours, once", async () => {
    for (let i = 10; i < 35; i++) {
      await fetched(`Registered Nurse ${i}`, { postedAt: new Date(clock.now().getTime() + i) });
    }
    await fetchRun();
    expect(askedIn()).toHaveLength(25);
    clock.advance(5 * HOUR_MS);
    await hourly();
    expect(anthropic.calls).toEqual([]);

    clock.advance(HOUR_MS);
    anthropic.script(...Array.from({ length: 20 }, () => answer()));
    await hourly();
    expect(anthropic.calls).toHaveLength(20);
    expect(await titles()).toEqual(Array.from({ length: 20 }, (_, i) => `Registered Nurse ${i + 15}`));
    clock.advance(HOUR_MS);
    await hourly();
    expect(anthropic.calls).toHaveLength(20);

    // When the batch is done after all, those keep the Match they have.
    const scoredAt = new Map((await saved()).map((m) => [m.title, m.scoredAt]));
    anthropic.batches[0]!.end(always(answer({ work: "unrelated" })));
    await hourly();
    const now = await saved();
    expect(now).toHaveLength(25);
    for (const m of now) expect(m.label).toBe(scoredAt.has(m.title) ? "strong" : "unlikely");
  });

  it("sends again the ones that expired, at no cost", async () => {
    await fetched("Registered Nurse A");
    await fetched("Registered Nurse B");
    await fetchRun();
    clock.advance(DAY_MS);
    anthropic.batches[0]!.end((asked) => (asked.includes("Nurse A") ? answer() : { expired: true }));
    await hourly();
    expect(await titles()).toEqual(["Registered Nurse A"]);
    expect(askedIn(1)).toEqual(["Registered Nurse B"]);
    expect((await ledger()).map((row) => row.status).sort()).toEqual(["released", "reserved", "settled"]);
  });

  it("waits a week to ask again about ones the AI couldn't answer", async () => {
    await fetched("Registered Nurse A");
    await fetched("Registered Nurse B");
    await fetchRun();
    anthropic.batches[0]!.end((asked) =>
      asked.includes("Nurse A") ? { status: 400 } : { stopReason: "max_tokens" },
    );
    await hourly();
    expect(await status()).toEqual(["failed", "failed"]);
    expect(await titles()).toEqual([]);
    expect(anthropic.batches).toHaveLength(1);
    clock.advance(8 * DAY_MS);
    await hourly();
    expect(anthropic.batches).toHaveLength(2);
  });

  it("drops answers about an older Resume, Profile or wording, and asks again", async () => {
    const id = await fetched("Registered Nurse A");
    await fetched("Registered Nurse B");
    await fetchRun();
    await testDb.db
      .update(jobListings)
      .set({ description: `${WORDS} Now with nights.` })
      .where(eq(jobListings.id, id));
    anthropic.batches[0]!.end(always(answer()));
    await hourly();
    expect(await titles()).toEqual(["Registered Nurse B"]);
    expect(askedIn(1)).toEqual(["Registered Nurse A"]);

    await testDb.db.update(resumes).set({ redactedText: `${RESUME}\nACLS certified` });
    anthropic.batches[1]!.end(always(answer()));
    await hourly();
    expect(await titles()).toEqual(["Registered Nurse B"]);
    expect(askedIn(2)).toEqual(["Registered Nurse A"]);
  });

  it("is given up on 48 hours after Anthropic stops saying how it's going, counted as spent, and sent again", async () => {
    await fetched("Registered Nurse");
    await fetchRun();
    anthropic.batches[0]!.stopAnswering();

    clock.advance(47 * HOUR_MS);
    await hourly();
    expect(await status()).toEqual(["pending"]);
    expect(await ledger()).toMatchObject([{ status: "reserved" }]);
    expect(anthropic.batches).toHaveLength(1);
    expect(anthropic.calls).toEqual([]);

    clock.advance(HOUR_MS);
    await hourly();
    // Anthropic may have run it, and charged for it.
    expect(await ledger()).toMatchObject([{ status: "settled" }, { status: "reserved" }]);
    expect(await status()).toEqual(["asked_again", "pending"]);
    expect(askedIn(1)).toEqual(["Registered Nurse"]);
  });

  it("costs nothing when Anthropic refuses it, and is sent next time", async () => {
    await fetched("Registered Nurse");
    anthropic.refuseBatch(500);
    await fetchRun();
    expect(await testDb.db.select().from(matchBatches)).toEqual([]);
    expect(await ledger()).toMatchObject([{ status: "released" }]);
    await hourly();
    expect(askedIn()).toEqual(["Registered Nurse"]);
  });

  it("costs nothing when it breaks before it's sent, and is sent next time", async () => {
    await fetched("Registered Nurse A", { postedAt: new Date(clock.now().getTime() + 2) });
    await fetched("Registered Nurse B", { postedAt: new Date(clock.now().getTime() + 1) });
    const last = await fetched("Registered Nurse C");
    // The database fails while the batch is being put together, at its last Job Listing.
    await testDb.db.execute(
      sql.raw(`create function fail_batch_item() returns trigger language plpgsql as $$
        begin
          if new.job_listing_id = '${last}' then raise exception 'connection lost'; end if;
          return new;
        end $$;
        create trigger fail_batch_item before insert on match_batch_items
          for each row execute function fail_batch_item();`),
    );
    try {
      await fetchRun();
    } finally {
      await testDb.db.execute(sql.raw("drop function fail_batch_item() cascade"));
    }
    expect(anthropic.batches).toEqual([]);

    clock.advance(HOUR_MS);
    await hourly();
    // What was set aside for it is given back, not counted as spent.
    const statuses = (await ledger()).map((row) => row.status);
    expect(statuses.slice(0, 3)).toEqual(["released", "released", "released"]);
    expect(askedIn()).toEqual(["Registered Nurse A", "Registered Nurse B", "Registered Nurse C"]);
  });

  it("is forgotten, with what it was about sent again, when a crash left it unsent", async () => {
    const id = await fetched("Registered Nurse");
    await spent(1_000);
    const [usage] = await testDb.db.update(aiUsage).set({ status: "reserved" }).returning();
    const at = clock.now();
    const [batch] = await testDb.db.insert(matchBatches).values({ userId, sentAt: at }).returning();
    await testDb.db.insert(matchBatchItems).values({
      batchId: batch!.id,
      userId,
      jobListingId: id,
      usageId: usage!.id,
      questionHash: "x",
      at,
    });
    await hourly();
    expect(anthropic.batches).toEqual([]);
    clock.advance(HOUR_MS);
    await hourly();
    expect(askedIn()).toEqual(["Registered Nurse"]);
    // It never reached Anthropic, so it cost nothing.
    expect((await ledger())[0]).toMatchObject({ id: usage!.id, status: "released" });
  });

  it("counts as spent when a crash left it unsaved after Anthropic took it", async () => {
    const id = await fetched("Registered Nurse");
    await spent(1_000);
    const [usage] = await testDb.db
      .update(aiUsage)
      .set({ status: "reserved", anthropicId: "msgbatch_lost" })
      .returning();
    const at = clock.now();
    const [batch] = await testDb.db.insert(matchBatches).values({ userId, sentAt: at }).returning();
    await testDb.db.insert(matchBatchItems).values({
      batchId: batch!.id,
      userId,
      jobListingId: id,
      usageId: usage!.id,
      questionHash: "x",
      at,
    });
    clock.advance(HOUR_MS);
    await hourly();
    expect((await ledger())[0]).toMatchObject({ id: usage!.id, status: "settled" });
  });
});

describe("batches long done", () => {
  it("are deleted 30 days after they're collected, but never one still waiting, or its reservations", async () => {
    await fetched("Registered Nurse A");
    await fetchRun();
    anthropic.batches[0]!.end(always(answer()));
    await hourly();
    expect(await titles()).toEqual(["Registered Nurse A"]);

    // One Anthropic hasn't finished, whose Job Listings were already scored right away.
    const waitingId = await fetched("Registered Nurse B");
    const at = clock.now();
    const [usage] = await testDb.db
      .insert(aiUsage)
      .values({
        at,
        userId,
        accountKind: "real",
        purpose: "match",
        model: "claude-haiku-5-5",
        reservedCostMicroUsd: 1_000,
        status: "reserved",
        anthropicId: "msgbatch_waiting",
      })
      .returning();
    const [waiting] = await testDb.db
      .insert(matchBatches)
      .values({ userId, sentAt: at, anthropicId: "msgbatch_waiting", fellBackAt: at })
      .returning();
    await testDb.db.insert(matchBatchItems).values({
      batchId: waiting!.id,
      userId,
      jobListingId: waitingId,
      usageId: usage!.id,
      questionHash: "x",
      at,
    });
    const batchIds = async () => (await testDb.db.select().from(matchBatches)).map((b) => b.id).sort();
    const itemsIn = async () => (await testDb.db.select().from(matchBatchItems)).map((i) => i.batchId);
    const [done] = (await batchIds()).filter((id) => id !== waiting!.id);

    clock.advance(30 * DAY_MS - 60_000);
    await hourly();
    expect(await batchIds()).toEqual([done, waiting!.id].sort());

    clock.advance(2 * 60_000);
    await hourly();
    expect(await batchIds()).toEqual([waiting!.id]);
    expect(await itemsIn()).toEqual([waiting!.id]);
    expect((await ledger()).find((row) => row.id === usage!.id)).toMatchObject({ status: "reserved" });
    // The Matches stay.
    expect(await titles()).toEqual(["Registered Nurse A"]);
  });
});

describe("logs, which are public", () => {
  it("never print a failed query's values, such as Resume quotes", async () => {
    await fetched("Registered Nurse");
    await fetchRun();
    anthropic.batches[0]!.end(always(answer()));
    // The database fails as the Match, with its quotes from the Resume, is saved.
    await testDb.db.execute(
      sql.raw(`create function fail_match() returns trigger language plpgsql as $$
        begin raise exception 'connection lost'; end $$;
        create trigger fail_match before insert on matches for each row execute function fail_match();`),
    );
    const lines: string[] = [];
    try {
      await runHourlyJob({
        db: testDb.db,
        clock,
        anthropic: anthropic.clients,
        logger: createLogger((line) => lines.push(line)),
      });
    } finally {
      await testDb.db.execute(sql.raw("drop function fail_match() cascade"));
    }

    const failed = lines.map((line) => JSON.parse(line)).filter((line) => line.level === "error");
    expect(failed).not.toEqual([]);
    for (const line of failed) expect(line.error).toMatchObject({ code: "P0001" });
    expect(lines.join("\n")).not.toContain("BLS certified");
  });
});
