import { createLogger } from "@ardua/core";
import { aiUsage, jobListings, matches, users } from "@ardua/core/schema";
import {
  createFakeAnthropic,
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type FakeAnthropic,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type { ScoringResponse } from "@ardua/shared";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET } from "./testing.ts";

// Scoring the newest Job Listings without waiting for a batch, when what a User looks for or is
// judged from changes; and how many are waiting.

const RESUME = "Registered Nurse, Dayton General, 2021 to 2024. BLS certified. Wound care on a busy ward.";
const PREFERENCES = {
  homeCity: "Dayton",
  homeState: "OH",
  targetTitles: ["Registered Nurse"],
  level: "mid",
  workModes: ["on_site", "hybrid"],
  acceptablePlaces: ["Dayton, OH"],
  employmentTypes: ["full_time"],
  relatedRolesAllowed: false,
};
const SEARCH = { name: "Blood", keywords: "phlebotomist", places: [], workModes: [], postedWithinDays: null };

let testDb: TestDatabase;
let anthropic: FakeAnthropic;
let after: Promise<void>[];
let cookie: string;
let userId: string;
let logs: string[];
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
beforeEach(async () => {
  for (const table of [users, jobListings, aiUsage]) await testDb.db.delete(table);
  clock.set(new Date());
  anthropic = createFakeAnthropic();
  after = [];
  logs = [];
  const user = await createUserWithSession(testDb.db, clock);
  userId = user.userId;
  cookie = sessionCookieFor(user.sessionToken);
});

const app = (clients: FakeAnthropic["clients"] | null = anthropic.clients) =>
  createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    anthropic: clients,
    runAfter: (work) => void after.push(work),
    logger: createLogger((line) => logs.push(line), { codedErrorMessages: true }),
  });
const logged = (event: string) =>
  logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((l) => l.event === event);

// Makes a request, and waits for what the server does after answering. Every call to the AI gets an
// answer. Returns the response, and how many Job Listings were asked about.
async function send(method: "post" | "put" | "delete", path: string, body: object = {}, as = cookie) {
  const asked = anthropic.calls.length;
  anthropic.script(
    ...Array.from({ length: 70 }, () => ({
      answer: {
        work: "target",
        location: "ok",
        locationQuote: "",
        contradictory: false,
        requirements: [],
        summary: "You fit.",
      },
    })),
  );
  const res = await request(app())[method](`/api${path}`).set("Cookie", as).send(body);
  expect(res.status, JSON.stringify(res.body)).toBeLessThan(300);
  await Promise.all(after.splice(0));
  return { body: res.body as { id: string }, asked: anthropic.calls.length - asked };
}

const setUp = (over: object = {}) => send("post", "/profile", { ...PREFERENCES, ...over });

// Job Listings a minute apart, newest last.
async function fetched(title: string, count: number, over: Partial<typeof jobListings.$inferInsert> = {}) {
  await testDb.db.insert(jobListings).values(
    Array.from({ length: count }, (_, i) => ({
      title: `${title} ${i + 1}`,
      companyName: "Miami Valley Health",
      locationText: "Dayton, OH",
      workMode: "on_site" as const,
      description: "We need you on our ward, three days a week. ".repeat(10),
      postedAt: new Date(clock.now().getTime() - (count - i) * 60_000),
      ...over,
    })),
  );
}
const scoredTitles = async () => {
  const rows = await testDb.db
    .select({ title: jobListings.title })
    .from(matches)
    .innerJoin(jobListings, eq(jobListings.id, matches.jobListingId));
  return rows.map((r) => r.title);
};
async function scoring(as = cookie, clients?: null): Promise<ScoringResponse> {
  return (await request(app(clients)).get("/api/scoring").set("Cookie", as).expect(200)).body;
}

describe("scoring right away", () => {
  it("scores the newest 20 after setup", async () => {
    await fetched("Registered Nurse", 25);
    expect((await setUp()).asked).toBe(20);
    expect((await scoredTitles()).sort()).toEqual(
      Array.from({ length: 20 }, (_, i) => `Registered Nurse ${i + 6}`).sort(),
    );
    expect(await scoring()).toEqual({ waiting: 5, standing: "ok" });
  });

  it("scores after a new Primary Resume, and a changed one", async () => {
    await fetched("Registered Nurse", 2);
    expect((await setUp()).asked).toBe(2);
    const first = await send("post", "/resumes/text", { text: RESUME.repeat(3) });
    expect(first.asked).toBe(2);
    const second = await send("post", "/resumes/text", { text: `${RESUME.repeat(3)} And more.` });
    expect(second.asked).toBe(0);
    expect((await send("put", `/resumes/${second.body.id}/primary`)).asked).toBe(2);
    // Deleting one that isn't Primary changes nothing; the Primary one does.
    const third = await send("post", "/resumes/text", { text: `${RESUME.repeat(3)} And yet more.` });
    expect((await send("delete", `/resumes/${third.body.id}`)).asked).toBe(0);
    const last = await send("delete", `/resumes/${second.body.id}?newPrimary=${first.body.id}`);
    expect(last.asked).toBe(2);
  });

  it("scores after a new Saved Search, and an edited one", async () => {
    await setUp();
    await fetched("Phlebotomist", 1);
    const created = await send("post", "/saved-searches", SEARCH);
    expect(created.asked).toBe(1);
    await fetched("Medical Assistant", 1);
    const edited = await send("put", `/saved-searches/${created.body.id}`, {
      ...SEARCH,
      keywords: "medical",
    });
    expect(edited.asked).toBe(1);
  });

  it("scores after the only Resume is deleted, as Loose Matches", async () => {
    await fetched("Registered Nurse", 2);
    await setUp();
    const only = await send("post", "/resumes/text", { text: RESUME.repeat(3) });
    expect((await send("delete", `/resumes/${only.body.id}`)).asked).toBe(2);
  });

  it("leaves a changed Profile fact to the next batch", async () => {
    await fetched("Registered Nurse", 2);
    await setUp();
    expect((await send("post", "/profile/skills", { name: "Wound care" })).asked).toBe(0);
    expect((await scoring()).waiting).toBe(0);
  });

  it.each([
    ["changed target titles", { targetTitles: ["Phlebotomist"] }, 1],
    ["a place added", { acceptablePlaces: ["Dayton, OH", "Tampa, FL"] }, 2],
    ["a work mode taken away", { workModes: ["on_site"] }, 0],
    ["no change", {}, 0],
  ])("scores for %s only if it lets more through", async (_what, change, asked) => {
    await setUp();
    await fetched("Phlebotomist", 1);
    await fetched("Registered Nurse (Tampa)", 2, { locationText: "Tampa, FL" });
    const saved = await send("put", "/profile/preferences", { ...PREFERENCES, ...change });
    expect(saved.asked).toBe(asked);
  });

  it("scores at most 60 a day", async () => {
    await fetched("Registered Nurse", 70);
    const asked = [(await setUp()).asked];
    for (let i = 0; i < 3; i++) asked.push((await send("post", "/saved-searches", SEARCH)).asked);
    expect(asked).toEqual([20, 20, 20, 0]);
    // Opening one still scores it.
    const [unscored] = (
      await testDb.db
        .select({ id: jobListings.id })
        .from(jobListings)
        .where(eq(jobListings.title, "Registered Nurse 1"))
    ).map((row) => row.id);
    expect((await send("post", `/job-listings/${unscored}/score`)).asked).toBe(1);
    clock.advance(24 * 60 * 60 * 1000 + 1);
    expect((await send("post", "/saved-searches", SEARCH)).asked).toBe(9);
  });

  it("looks through nothing once the day's 60 are used, or the AI limit is reached", async () => {
    await fetched("Registered Nurse", 60);
    await setUp();
    for (let i = 0; i < 2; i++) await send("post", "/saved-searches", SEARCH);
    expect(await scoredTitles()).toHaveLength(60);
    // Anything that looked through the Job Listings would wait, then give up after 3 seconds.
    const holder = await testDb.db.$client.connect();
    const looksThrough = async () => {
      const started = Date.now();
      await send("post", "/saved-searches", SEARCH);
      return Date.now() - started;
    };
    try {
      await holder.query("begin; lock table job_listings in access exclusive mode");
      expect(await looksThrough()).toBeLessThan(2000);
      await holder.query("rollback");

      clock.advance(24 * 60 * 60 * 1000 + 1);
      await testDb.db.update(users).set({ monthlyAiLimitMicroUsd: 0 });
      await holder.query("begin; lock table job_listings in access exclusive mode");
      expect(await looksThrough()).toBeLessThan(2000);
    } finally {
      await holder.query("rollback");
      holder.release();
    }
  }, 30_000);

  it("stays within the AI limit", async () => {
    await testDb.db.update(users).set({ monthlyAiLimitMicroUsd: 0 });
    await fetched("Registered Nurse", 2);
    expect((await setUp()).asked).toBe(0);
    expect(await scoring()).toEqual({ waiting: 2, standing: "capped" });
    await testDb.db.update(users).set({ monthlyAiLimitMicroUsd: 1_000_000 });
    expect(await scoring(cookie, null)).toEqual({ waiting: 2, standing: "paused" });
  });

  it("gives up counting what's waiting when the database itself is slow, not trying each Saved Search", async () => {
    await testDb.db.update(users).set({ monthlyAiLimitMicroUsd: 0 });
    await setUp();
    for (let i = 0; i < 3; i++) await send("post", "/saved-searches", SEARCH);
    const holder = await testDb.db.$client.connect();
    try {
      await holder.query("begin; lock table job_listings in access exclusive mode");
      const started = Date.now();
      const res = await request(app()).get("/api/scoring").set("Cookie", cookie);
      expect(res.status).toBe(500);
      // Once together, then without the Saved Searches: 3 seconds each.
      expect(Date.now() - started).toBeLessThan(9000);
    } finally {
      await holder.query("rollback");
      holder.release();
    }
  }, 30_000);

  it("counts only new ones as waiting, though older ones are scored too", async () => {
    await testDb.db.update(users).set({ monthlyAiLimitMicroUsd: 0 });
    await setUp();
    await fetched("Registered Nurse", 1);
    const old = new Date(clock.now().getTime() - 4 * 24 * 60 * 60 * 1000);
    await fetched("Registered Nurse (old)", 2, { postedAt: old });
    expect((await scoring()).waiting).toBe(1);
    await testDb.db.update(users).set({ monthlyAiLimitMicroUsd: 1_000_000 });
    expect((await send("post", "/saved-searches", SEARCH)).asked).toBe(3);
  });

  it("leaves reworded Job Listings to the batch, so newer reworded ones don't hold up unscored ones", async () => {
    await fetched("Registered Nurse", 21);
    expect((await setUp()).asked).toBe(20);
    // The 20 newest were scored over a week ago, and their wording has changed since.
    const weekAgo = new Date(clock.now().getTime() - 8 * 24 * 60 * 60 * 1000);
    await testDb.db.update(matches).set({ scoredAt: weekAgo });
    await testDb.db.update(jobListings).set({ wordingChangedAt: clock.now() });
    logs = [];
    expect((await send("post", "/saved-searches", SEARCH)).asked).toBe(1);
    expect(await scoredTitles()).toContain("Registered Nurse 1");
    expect(logged("scored_right_away")).toMatchObject([{ asked: 1, scored: 1 }]);
  });

  it("isn't for Demo Accounts", async () => {
    const demo = await startDemo(app());
    await fetched("Frontend Developer", 2);
    expect((await send("post", "/saved-searches", SEARCH, demo)).asked).toBe(0);
    expect((await scoring(demo)).waiting).toBe(0);
  });
});

describe("a changed Profile", () => {
  it("makes every Match out of date, to be scored again", async () => {
    await fetched("Registered Nurse", 1);
    await setUp();
    const outOfDate = async () =>
      (await testDb.db.select().from(matches).where(eq(matches.userId, userId))).map((m) => m.needsRescoring);
    expect(await outOfDate()).toEqual([false]);
    await send("put", "/profile/preferences", PREFERENCES);
    expect(await outOfDate()).toEqual([false]);
    await send("post", "/profile/skills", { name: "Wound care" });
    expect(await outOfDate()).toEqual([true]);
    expect((await scoring()).waiting).toBe(0);
  });
});
