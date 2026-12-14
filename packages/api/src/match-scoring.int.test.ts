import {
  createFakeAnthropic,
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type FakeAnthropic,
  type ScriptedReply,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import {
  aiUsage,
  applications,
  demoIpCounts,
  jobListings,
  matches,
  pastedDescriptions,
  projects,
  resumes,
  users,
} from "@ardua/core/schema";
import type {
  AiUsageResponse,
  DemoStatusResponse,
  JobDetails,
  JobListingsResponse,
  ScoreResponse,
  SetupProfileRequest,
} from "@ardua/shared";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import {
  freshClientAddress,
  sessionCookieFor,
  startDemo,
  TEST_AUTH_SECRET,
  testLogger,
  userIdFromCookie,
} from "./testing.ts";

let testDb: TestDatabase;
let anthropic: FakeAnthropic;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
// The app-wide limits cover every account, so each test starts with an empty ledger.
beforeEach(async () => {
  await testDb.db.delete(aiUsage);
  await testDb.db.delete(demoIpCounts);
  anthropic = createFakeAnthropic();
});

const app = () =>
  createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    anthropic: anthropic.clients,
    logger: testLogger,
  });

const RESUME =
  "Registered Nurse, Dayton General, 2021 to 2024\nCared for patients on a 30-bed ward\nBLS certified";
const PROFILE: SetupProfileRequest = {
  homeCity: "Dayton",
  homeState: "OH",
  targetTitles: ["Registered Nurse"],
  level: "mid",
  workModes: ["on_site", "hybrid"],
  acceptablePlaces: ["Dayton, OH"],
  employmentTypes: ["full_time"],
  skills: [{ name: "Wound care" }],
};

// A real User, through setup. With a Primary Resume unless told otherwise.
async function newUser({ resume = true, profile = {} as Partial<SetupProfileRequest> } = {}) {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
  const cookie = sessionCookieFor(sessionToken);
  await request(app())
    .post("/api/profile")
    .set("Cookie", cookie)
    .send({ ...PROFILE, ...profile })
    .expect(201);
  if (resume) {
    await testDb.db.insert(resumes).values({
      userId,
      fileName: "resume.pdf",
      fileType: "application/pdf",
      sizeBytes: 1,
      extractedText: `Jo Nurse jo@example.test\n${RESUME}`,
      redactedText: RESUME,
      isPrimary: true,
      createdAt: clock.now(),
    });
  }
  return { userId, cookie };
}

async function newDemo() {
  const cookie = await startDemo(app());
  return { userId: await userIdFromCookie(testDb.db, cookie), cookie };
}

const DESCRIPTION =
  "We need a nurse for our surgical ward. Must have: 2+ years of nursing experience. " +
  "Current BLS certification required. Wound care skills preferred. You will work on site in Dayton, " +
  "three twelve-hour shifts a week, with a team of eight nurses.";

async function fetched(over: Partial<typeof jobListings.$inferInsert> = {}): Promise<string> {
  const [row] = await testDb.db
    .insert(jobListings)
    .values({
      title: "Ward Nurse",
      companyName: "Miami Valley Health",
      locationText: "Dayton, OH",
      workMode: "on_site",
      description: DESCRIPTION,
      postedAt: clock.now(),
      ...over,
    })
    .returning({ id: jobListings.id });
  return row!.id;
}

const requirement = (over = {}) => ({
  listingQuote: "Current BLS certification required",
  kind: "credential",
  mustHave: true,
  yearsRequired: null,
  pastJobs: [],
  evidenceQuote: "BLS certified",
  verdict: "met",
  ...over,
});
// A past job the AI says counts toward required years.
const pastJob = (over = {}) => ({
  title: "Registered Nurse",
  quote: "Registered Nurse, Dayton General, 2021 to 2024",
  fit: "same",
  internship: false,
  startDate: "2021-01",
  endDate: "2023-12",
  ...over,
});
const YEARS = requirement({
  listingQuote: "2+ years of nursing experience",
  kind: "experience",
  yearsRequired: 2,
  pastJobs: [pastJob()],
  evidenceQuote: "",
});
const checklist = (over = {}) => ({
  work: "target",
  location: "ok",
  locationQuote: "",
  contradictory: false,
  requirements: [requirement(), YEARS],
  summary: "You have the certification and the years.",
  ...over,
});
const answers = (over = {}): ScriptedReply => ({ answer: checklist(over) });

const postScore = (cookie: string, id: string, address = freshClientAddress()) =>
  request(app()).post(`/api/job-listings/${id}/score`).set("Cookie", cookie).set("X-Real-IP", address);
async function score(cookie: string, id: string, address?: string): Promise<ScoreResponse> {
  return (await postScore(cookie, id, address).expect(200)).body as ScoreResponse;
}
const open = async (cookie: string, id: string) =>
  (await request(app()).get(`/api/job-listings/${id}`).set("Cookie", cookie).expect(200)).body as JobDetails;
const feed = async (cookie: string, tab = "for-you") =>
  (await request(app()).get(`/api/job-listings?tab=${tab}`).set("Cookie", cookie).expect(200))
    .body as JobListingsResponse;
const ledger = (userId: string) => testDb.db.select().from(aiUsage).where(eq(aiUsage.userId, userId));

// Earlier spending this month, as the ledger holds it.
async function spent(microUsd: number, over: Partial<typeof aiUsage.$inferInsert> = {}) {
  await testDb.db.insert(aiUsage).values({
    at: clock.now(),
    accountKind: "real",
    purpose: "match",
    model: "claude-haiku-5-5",
    reservedCostMicroUsd: microUsd,
    actualCostMicroUsd: microUsd,
    status: "settled",
    ...over,
  });
}

describe("scoring a Job Listing", () => {
  it("scores an unscored one, shows the Match, and ranks it in the feed", async () => {
    const { cookie } = await newUser();
    const id = await fetched({ title: "Scored Nurse" });
    expect(await open(cookie, id)).toMatchObject({ match: null, unscored: { reason: "ready" } });
    anthropic.script(answers());

    const { jobListing, refusal } = await score(cookie, id);

    expect(refusal).toBeNull();
    expect(jobListing.unscored).toBeNull();
    expect(jobListing.match).toMatchObject({
      label: "strong",
      isLoose: false,
      counts: { met: 2, partial: 0, notMet: 0, unknown: 0 },
    });
    expect(jobListing.match!.requirements.map((r) => r.evidenceSource)).toEqual(["resume", "resume"]);
    expect((await feed(cookie)).jobListings.map((j) => j.id)).toContain(id);
  });

  it("asks Haiku with thinking off, about the redacted Resume only", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(answers());
    await score(cookie, id);

    const { account, params } = anthropic.calls[0]!;
    expect(account).toBe("real");
    expect(params).toMatchObject({ model: "claude-haiku-5-5", thinking: { type: "disabled" } });
    const sent = JSON.stringify(params);
    expect(sent).toContain("Cared for patients");
    expect(sent).not.toContain("jo@example.test");
  });

  it("leaves one that already has a Match alone", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(answers());
    await score(cookie, id);
    expect((await score(cookie, id)).jobListing.match!.label).toBe("strong");
    expect(anthropic.calls).toHaveLength(1);
  });

  // A reply that comes when the test says so.
  function heldReply() {
    let send!: (reply: ScriptedReply) => void;
    anthropic.script(new Promise<ScriptedReply>((resolve) => (send = resolve)));
    return send;
  }

  it("pays once for two requests at once, and tells the second to ask again for the Match", async () => {
    const { cookie, userId } = await newUser();
    const id = await fetched();
    const send = heldReply();
    let done = 0;
    const both = [score(cookie, id), score(cookie, id)].map(async (scoring) => {
      const scored = await scoring;
      done++;
      return scored;
    });
    await expect.poll(() => done).toBe(1);
    const loser = await Promise.race(both);
    expect(loser).toMatchObject({ refusal: "in_progress", jobListing: { unscored: { reason: "ready" } } });

    send(answers());
    const results = await Promise.all(both);
    expect(results.filter((r) => r.jobListing.match)).toHaveLength(1);
    expect((await score(cookie, id)).jobListing.match!.label).toBe("strong");
    expect(anthropic.calls).toHaveLength(1);
    expect(await ledger(userId)).toMatchObject([{ status: "settled" }]);
  });

  it("doesn't pay again while the first is asking about its quotes", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(answers({ requirements: [requirement({ evidenceQuote: "Made up words" })] }));
    const send = heldReply();
    const first = score(cookie, id);
    await expect.poll(() => anthropic.calls.length).toBe(2);
    expect((await score(cookie, id)).refusal).toBe("in_progress");
    send({ answer: { quotes: [] } });
    expect((await first).jobListing.match).not.toBeNull();
    expect(anthropic.calls).toHaveLength(2);
  });

  it("gives the first's Match to a request that was about to score when it was saved", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    const send = heldReply();
    const first = score(cookie, id);
    await expect.poll(() => anthropic.calls.length).toBe(1);

    // The second sees no Match, then waits its turn to check the limits until the first is done.
    let second!: Promise<ScoreResponse>;
    await testDb.db.transaction(async (tx) => {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ai_spending'))`);
      second = score(cookie, id);
      await expect
        .poll(async () => {
          const waiting = sql`select 1 from pg_locks l join pg_database d on d.oid = l.database
            where d.datname = current_database() and l.locktype = 'advisory' and not l.granted`;
          return (await testDb.db.execute(waiting)).rowCount;
        })
        .toBe(1);
      send(answers());
      expect((await first).jobListing.match).not.toBeNull();
    });
    expect(await second).toMatchObject({ refusal: null, jobListing: { match: { label: "strong" } } });
    expect(anthropic.calls).toHaveLength(1);
  });

  it("scores a Job Listing again once a call that never finished is too old to be running", async () => {
    const { cookie, userId } = await newUser();
    const id = await fetched();
    await spent(1, { userId, jobListingId: id, status: "reserved", actualCostMicroUsd: null });
    expect((await score(cookie, id)).refusal).toBe("in_progress");
    const before = new Date(clock.now().getTime() - 3 * 60_000);
    await testDb.db.update(aiUsage).set({ at: before }).where(eq(aiUsage.userId, userId));
    anthropic.script(answers());
    expect((await score(cookie, id)).jobListing.match).not.toBeNull();
  });

  it("scores two Job Listings, or one for two Users, at once", async () => {
    const [one, two] = [await newUser(), await newUser()];
    const [id, other] = [await fetched(), await fetched()];
    anthropic.script(answers(), answers(), answers());
    const all = await Promise.all([score(one.cookie, id), score(one.cookie, other), score(two.cookie, id)]);
    expect(all.every((r) => r.jobListing.match)).toBe(true);
  });

  it("marks a fact found only in the Profile, and compares years itself", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(
      answers({
        requirements: [
          requirement({ listingQuote: "Wound care skills", kind: "skill", evidenceQuote: "Wound care" }),
          // The AI says met, but 1 of 2 years is partial.
          { ...YEARS, pastJobs: [pastJob({ endDate: "2021-12" })] },
        ],
      }),
    );
    const { match } = (await score(cookie, id)).jobListing;
    expect(match!.requirements.map((r) => [r.evidenceSource, r.verdict])).toEqual([
      ["profile", "met"],
      ["resume", "partial"],
    ]);
  });

  // Two years of nursing are required.
  const WARD = "Cared for patients on a 30-bed ward";
  it.each<[string, string, object[]]>([
    ["met", "enough of the same work", [pastJob()]],
    ["partial", "enough only with adjacent work", [pastJob({ fit: "adjacent", quote: WARD })]],
    ["partial", "enough only with an internship", [pastJob({ internship: true })]],
    [
      "partial",
      "same and adjacent work together",
      [
        pastJob({ endDate: "2021-12" }),
        pastJob({ fit: "adjacent", quote: WARD, startDate: "2022-01", endDate: null }),
      ],
    ],
    ["not_met", "too little adjacent work", [pastJob({ fit: "adjacent", quote: WARD, endDate: "2021-06" })]],
    [
      "not_met",
      "jobs at the same time, counted once",
      [pastJob({ endDate: "2021-08" }), pastJob({ fit: "adjacent", quote: WARD, endDate: "2021-08" })],
    ],
    ["not_met", "only unrelated work", [pastJob({ fit: "unrelated" })]],
    ["not_met", "no past jobs", []],
    ["not_met", "adjacent work shown only by a job title", [pastJob({ fit: "adjacent" })]],
    ["unknown", "a job with no dates", [pastJob({ startDate: null, endDate: null })]],
  ])("judges required years %s for %s", async (verdict, _why, pastJobs) => {
    const { cookie } = await newUser();
    anthropic.script(answers({ requirements: [{ ...YEARS, pastJobs, verdict: "met" }] }));
    const { match } = (await score(cookie, await fetched())).jobListing;
    expect(match!.requirements[0]!.verdict).toBe(verdict);
  });

  it("shows the past job that counts, and asks again for its quote if it wasn't found", async () => {
    const { cookie } = await newUser();
    const pastJobs = [pastJob({ fit: "adjacent", quote: "Made up words" })];
    anthropic.script(answers({ requirements: [{ ...YEARS, pastJobs }] }), {
      answer: { quotes: [{ id: "0.job.0", quote: WARD }] },
    });
    const { match } = (await score(cookie, await fetched())).jobListing;
    expect(match!.requirements[0]).toMatchObject({
      verified: true,
      verdict: "partial",
      evidenceQuote: WARD,
      evidenceSource: "resume",
    });
  });

  it("gives a User without a Resume a Loose Match, where missing details don't count against them", async () => {
    const { cookie } = await newUser({ resume: false });
    const id = await fetched();
    const missing = requirement({ evidenceQuote: "", verdict: "not_met" });
    anthropic.script(answers({ requirements: [missing, { ...missing }, { ...missing }] }));
    const { match } = (await score(cookie, id)).jobListing;
    expect(match).toMatchObject({ label: "possible", isLoose: true, counts: { notMet: 0, unknown: 3 } });

    const other = await fetched();
    anthropic.script(answers({ work: "unrelated", requirements: [] }));
    expect((await score(cookie, other)).jobListing.match!.label).toBe("unlikely");
  });

  it("puts a conflict the AI found under Probably not for you, with the listing's words", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(answers({ location: "conflict", locationQuote: "three twelve-hour shifts a week" }));
    await score(cookie, id);

    const card = (await feed(cookie, "not-for-you")).jobListings.find((j) => j.id === id);
    expect(card!.match!.conflictQuote).toBe("three twelve-hour shifts a week");
    expect((await feed(cookie)).jobListings.map((j) => j.id)).not.toContain(id);
  });

  it("keeps a hand-added Job Listing out of the feed once it's scored", async () => {
    const { cookie, userId } = await newUser();
    const id = await fetched({ kind: "hand_added", ownerUserId: userId });
    anthropic.script(answers());
    expect((await score(cookie, id)).jobListing.match).not.toBeNull();
    expect((await feed(cookie)).jobListings.map((j) => j.id)).not.toContain(id);
  });

  it("never reaches another account's Job Listing, or scores for a signed-out visitor", async () => {
    const owner = await newUser();
    const other = await newUser();
    const id = await fetched({ kind: "hand_added", ownerUserId: owner.userId });
    expect((await postScore(other.cookie, id)).status).toBe(404);
    expect((await postScore("", id)).status).toBe(401);
    expect((await postScore(other.cookie, "not-an-id")).status).toBe(404);
  });

  it("waits for setup to be finished", async () => {
    const { sessionToken } = await createUserWithSession(testDb.db, clock);
    const res = await postScore(sessionCookieFor(sessionToken), await fetched());
    expect([res.status, res.body.code]).toEqual([409, "no_profile"]);
  });
});

describe("quotes", () => {
  const MADE_UP = "Ten years running a hospital";

  it("asks once more for quotes that weren't found, and uses the corrected ones", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(answers({ requirements: [requirement({ evidenceQuote: MADE_UP }), YEARS] }), {
      answer: { quotes: [{ id: "0.evidence", quote: "BLS certified" }] },
    });
    const { match } = (await score(cookie, id)).jobListing;
    expect(match!.requirements[0]).toMatchObject({
      verified: true,
      verdict: "met",
      evidenceQuote: "BLS certified",
    });
    expect(anthropic.calls).toHaveLength(2);
    expect(JSON.stringify(anthropic.calls[1]!.params.messages.at(-1))).toContain("0.evidence");
  });

  it("shows Couldn't verify, judged unknown, when the second try fails too", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(
      answers({
        requirements: [
          requirement({ evidenceQuote: MADE_UP }),
          requirement({ listingQuote: "Must own a horse", evidenceQuote: "", verdict: "not_met" }),
        ],
      }),
      { answer: { quotes: [{ id: "0.evidence", quote: "Still made up" }] } },
    );
    const { match } = (await score(cookie, id)).jobListing;
    expect(match!.requirements.map((r) => [r.verified, r.verdict])).toEqual([
      [false, "unknown"],
      [false, "unknown"],
    ]);
    expect(anthropic.calls).toHaveLength(2);
  });

  it("doesn't trust a met requirement without evidence, or a conflict without the listing's words", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(
      answers({
        location: "conflict",
        locationQuote: "Relocate to Alaska",
        requirements: [requirement({ evidenceQuote: "" }), YEARS],
      }),
      { answer: { quotes: [] } },
    );
    const { match } = (await score(cookie, id)).jobListing;
    expect(match).toMatchObject({ conflictQuote: null, warnings: ["Check location"], locationQuote: "" });
    expect(match!.requirements[0]).toMatchObject({ verified: false, verdict: "unknown" });
    expect((await feed(cookie)).jobListings.map((j) => j.id)).toContain(id);
  });

  it("doesn't ask again when an unclear location has no quote", async () => {
    const { cookie } = await newUser();
    anthropic.script(answers({ location: "unclear", locationQuote: " " }));
    const { match } = (await score(cookie, await fetched())).jobListing;
    expect(match).toMatchObject({ label: "strong", warnings: ["Check location"], locationQuote: "" });
    expect(anthropic.calls).toHaveLength(1);
  });

  it.each([
    { location: "unclear", locationQuote: "Somewhere in Alaska" },
    { location: "conflict", locationQuote: "" },
  ])("still asks again about $location with the quote '$locationQuote'", async (location) => {
    const { cookie } = await newUser();
    anthropic.script(answers(location), { answer: { quotes: [] } });
    await score(cookie, await fetched());
    expect(anthropic.calls).toHaveLength(2);
  });

  it("still makes the Match when the second try fails", async () => {
    const { cookie } = await newUser();
    const id = await fetched();
    anthropic.script(answers({ requirements: [requirement({ evidenceQuote: MADE_UP }), YEARS] }), {
      status: 529,
    });
    expect((await score(cookie, id)).jobListing.match!.requirements[0]!.verified).toBe(false);
  });
});

describe("Profile filters", () => {
  it.each<[string, Partial<typeof jobListings.$inferInsert>, Partial<SetupProfileRequest>]>([
    ["an internship", { title: "Nursing Intern" }, {}],
    ["part-time work", { title: "Nurse (Part-Time)" }, {}],
    ["contract work", { title: "Nurse - Contract" }, {}],
    ["full-time work", { title: "Full Time Nurse" }, { employmentTypes: ["part_time"] }],
    ["a director", { title: "Director of Nursing" }, {}],
    ["an internship in a season", { title: "Nursing Internship Summer 2027" }, {}],
    ["a distant city in Oregon", { locationText: "Portland, OR" }, {}],
    [
      "a distant city, for a User in Oregon",
      { locationText: "Austin, TX" },
      { homeCity: "Salem", homeState: "OR", acceptablePlaces: ["Portland, OR"] },
    ],
    ["a senior title, for entry level", { title: "Senior Nurse" }, { level: "entry" }],
    ["a junior title, for senior level", { title: "Junior Nurse" }, { level: "senior" }],
    ["a distant city", { locationText: "Denver, CO" }, {}],
    ["only distant cities", { locationText: "Denver, CO; Austin, Texas, United States" }, {}],
    ["on-site work, for remote only", { locationText: null }, { workModes: ["remote"] }],
    ["remote work, for on-site only", { workMode: "remote" }, { workModes: ["on_site"] }],
    ["several levels, all too far", { title: "Senior/Lead Software Engineer" }, { level: "entry" }],
    ["a level raised by another", { title: "Senior Director of Nursing" }, {}],
    ["contract work in parentheses", { title: "Nurse (Contract)" }, {}],
    ["contract work with its place", { title: "Nurse (Contract, Remote)" }, {}],
    ["contract work with its length", { title: "Nurse (6-month contract)" }, {}],
    ["an internship before its field", { title: "Intern - Marketing" }, {}],
    ["an internship that's also a co-op", { title: "Nursing Intern/Co-op" }, {}],
    ["Washington state, after a city", { locationText: "Seattle, Washington" }, {}],
    ["Washington state, shortened", { locationText: "Seattle, WA" }, {}],
  ])("rule out %s without spending AI", async (_what, listing, profile) => {
    const { cookie, userId } = await newUser({ profile });
    const id = await fetched(listing);
    const { jobListing, refusal } = await score(cookie, id);
    expect(refusal).toBeNull();
    expect(jobListing).toMatchObject({ match: null, unscored: { reason: "outside_profile" } });
    expect(jobListing.unscored!.detail).toBeTruthy();
    expect(anthropic.calls).toHaveLength(0);
    expect(await ledger(userId)).toEqual([]);
  });

  it.each<[string, Partial<typeof jobListings.$inferInsert>, Partial<SetupProfileRequest>]>([
    ["a senior title, for mid level", { title: "Senior Nurse" }, {}],
    ["Senior Living, which isn't a level", { title: "Senior Living Nurse" }, { level: "entry" }],
    ["Staff Nurse, which isn't a level", { title: "Staff Nurse" }, { level: "entry" }],
    ["a level the User asked for", { title: "Director of Nursing" }, { targetTitles: ["Nursing Director"] }],
    ["an assistant to a lead", { title: "Executive Assistant to the Vice President" }, { level: "entry" }],
    ["Funeral Director, which isn't a level", { title: "Funeral Director" }, { level: "entry" }],
    ["work with interns, which isn't an internship", { title: "Internship Program Coordinator" }, {}],
    ["full-time or part-time", { title: "Nurse (full-time or part-time)" }, {}],
    ["Contract Specialist, which isn't contract work", { title: "Contract Specialist" }, {}],
    ["Internal, which isn't an internship", { title: "Internal Medicine Nurse" }, {}],
    ["a neighbouring state", { locationText: "Richmond, IN" }, {}],
    ["one acceptable place of several", { locationText: "Denver, CO or Dayton, OH" }, {}],
    ["a place code can't read", { locationText: "Greater Denver area" }, {}],
    ["a readable place beside one it can't read", { locationText: "Denver, CO; Cologne" }, {}],
    ["remote with a distant office", { locationText: "Denver, CO (Remote)", workMode: null }, {}],
    ["no place at all", { locationText: null, workMode: null }, {}],
    [
      "an acceptable place code can't read",
      { locationText: "Denver, CO" },
      { acceptablePlaces: ["Anywhere"] },
    ],
    ["hybrid, for on-site only", { workMode: "hybrid" }, { workModes: ["on_site"] }],
    ["a range of levels from near", { title: "Junior/Senior Software Engineer" }, { level: "entry" }],
    ["a range of levels to near", { title: "Junior/Senior Software Engineer" }, { level: "senior" }],
    ["a range in parentheses", { title: "Developer (Entry Level to Senior)" }, { level: "entry" }],
    ["a range from mid level", { title: "Mid/Senior Software Engineer" }, { level: "entry" }],
    [
      "one level of several the User asked for",
      { title: "Senior/Lead Software Engineer" },
      { level: "entry", targetTitles: ["Lead Software Engineer"] },
    ],
    ["contract law, which isn't contract work", { title: "Attorney (Contract Law)" }, {}],
    ["an Internship & something", { title: "Internship & Volunteer Coordinator" }, {}],
    ["an Internship/something", { title: "Internship/Co-op Program Manager" }, {}],
    ["Washington, which may be DC", { locationText: "Washington" }, {}],
    ["Washington, United States, which may be DC", { locationText: "Washington, United States" }, {}],
  ])("leave %s to the AI", async (_what, listing, profile) => {
    const { cookie } = await newUser({ profile });
    const id = await fetched(listing);
    expect((await open(cookie, id)).unscored).toEqual({ reason: "ready", detail: null });
  });
});

describe("a Job Listing without a full description", () => {
  it.each([null, "", "Nurse wanted. Apply on our site."])("spends no AI (%j)", async (description) => {
    const { cookie } = await newUser();
    const id = await fetched({ description });
    const { jobListing } = await score(cookie, id);
    expect(jobListing.unscored!.reason).toBe("not_enough_detail");
    expect(anthropic.calls).toHaveLength(0);
  });

  const paste = (cookie: string, id: string, description: string) =>
    request(app()).put(`/api/job-listings/${id}/description`).set("Cookie", cookie).send({ description });

  it("can be scored once its User pastes one, which only they see", async () => {
    const { cookie } = await newUser();
    const other = await newUser();
    const id = await fetched({ description: null });

    const res = await paste(cookie, id, DESCRIPTION).expect(200);
    expect(res.body).toMatchObject({ description: DESCRIPTION, unscored: { reason: "ready" } });
    anthropic.script(answers());
    expect((await score(cookie, id)).jobListing.match!.label).toBe("strong");

    expect(await open(other.cookie, id)).toMatchObject({
      description: null,
      unscored: { reason: "not_enough_detail" },
    });
  });

  const CORRECTED = DESCRIPTION.replace("surgical", "children's");

  it("can have a wrong one replaced, which clears that User's Match so it's scored again", async () => {
    const { cookie } = await newUser();
    const other = await newUser();
    const id = await fetched({ description: "Nurse wanted." });
    expect(await open(cookie, id)).toMatchObject({ descriptionPasted: false });
    for (const user of [cookie, other.cookie]) {
      await paste(user, id, DESCRIPTION).expect(200);
      anthropic.script(answers());
      await score(user, id);
    }

    const res = await paste(cookie, id, CORRECTED).expect(200);
    expect(res.body).toMatchObject({
      description: CORRECTED,
      descriptionPasted: true,
      match: null,
      unscored: { reason: "ready" },
    });
    expect((await feed(cookie)).jobListings.map((j) => j.id)).not.toContain(id);
    anthropic.script(answers());
    expect((await score(cookie, id)).jobListing.match).not.toBeNull();
    expect(JSON.stringify(anthropic.calls.at(-1)!.params)).toContain("children's ward");

    expect(await open(other.cookie, id)).toMatchObject({
      description: DESCRIPTION,
      match: { label: "strong" },
    });
  });

  it("can have one replaced before it's scored", async () => {
    const { cookie } = await newUser();
    const id = await fetched({ description: null });
    await paste(cookie, id, DESCRIPTION).expect(200);
    expect((await paste(cookie, id, CORRECTED).expect(200)).body.description).toBe(CORRECTED);
  });

  it("doesn't save a Match of text replaced while it was being scored", async () => {
    const { cookie } = await newUser();
    const id = await fetched({ description: null });
    await paste(cookie, id, DESCRIPTION).expect(200);
    let send!: (reply: ScriptedReply) => void;
    anthropic.script(new Promise<ScriptedReply>((resolve) => (send = resolve)));
    const scoring = score(cookie, id);
    await expect.poll(() => anthropic.calls.length).toBe(1);
    await paste(cookie, id, CORRECTED).expect(200);
    send(answers());
    expect(await scoring).toMatchObject({ refusal: "in_progress", jobListing: { match: null } });

    anthropic.script(answers({ summary: "About the new text." }));
    expect((await score(cookie, id)).jobListing.match!.summary).toBe("About the new text.");
  });

  it("uses a Job Listing's own full description once it has one", async () => {
    const { cookie } = await newUser();
    const id = await fetched({ description: null });
    await paste(cookie, id, CORRECTED).expect(200);
    await testDb.db.update(jobListings).set({ description: DESCRIPTION }).where(eq(jobListings.id, id));
    expect(await open(cookie, id)).toMatchObject({ description: DESCRIPTION, descriptionPasted: false });
    expect((await paste(cookie, id, CORRECTED)).status).toBe(409);
  });

  it("refuses text too short or too long, one that has a full description, and Demo Accounts", async () => {
    const { cookie } = await newUser();
    const id = await fetched({ description: null });
    expect((await paste(cookie, id, "Too short")).status).toBe(400);
    expect((await paste(cookie, id, "x".repeat(20_001))).status).toBe(400);
    expect((await paste(cookie, await fetched(), DESCRIPTION)).status).toBe(409);
    expect((await paste((await newDemo()).cookie, id, DESCRIPTION)).status).toBe(403);
    const { userId } = await newUser();
    const theirs = await fetched({ kind: "hand_added", ownerUserId: userId, description: null });
    expect((await paste(cookie, theirs, DESCRIPTION)).status).toBe(404);
    expect(
      await testDb.db.select().from(pastedDescriptions).where(eq(pastedDescriptions.jobListingId, id)),
    ).toEqual([]);
  });
});

describe("long text cut short", () => {
  // Emoji take two characters, so from one of these two starts the cut falls inside one.
  it.each(["", "x"])("never splits an emoji (after '%s')", async (start) => {
    const emoji = start + "🙂".repeat(10_100);
    const { cookie, userId } = await newUser();
    await testDb.db.update(resumes).set({ redactedText: emoji }).where(eq(resumes.userId, userId));
    await testDb.db.insert(projects).values({ userId, name: "Long", description: emoji });
    anthropic.script(answers({ requirements: [] }));
    await score(cookie, await fetched({ description: emoji }));
    // JSON spells out half an emoji as an escape.
    const sent = JSON.stringify(anthropic.calls[0]!.params);
    expect(sent.match(/🙂/gu)!.length).toBeGreaterThan(29_000);
    expect(sent).not.toMatch(/\\ud[89a-f]/i);
  });
});

describe("the AI usage ledger", () => {
  it("records what a call cost, and none of what was said", async () => {
    const { cookie, userId } = await newUser();
    const id = await fetched();
    anthropic.script({
      answer: checklist(),
      usage: {
        input_tokens: 1000,
        cache_creation_input_tokens: 2000,
        cache_read_input_tokens: 4000,
        output_tokens: 500,
      },
    });
    await score(cookie, id);

    const [row] = await ledger(userId);
    expect(row).toMatchObject({
      accountKind: "real",
      purpose: "match",
      jobListingId: id,
      model: "claude-haiku-5-5",
      inputTokens: 3000,
      cachedInputTokens: 4000,
      outputTokens: 500,
      isBatch: false,
      status: "settled",
      anthropicId: "msg_1",
      // 1000 × $0.10 + 2000 × $0.125 + 4000 × $0.01 + 500 × $0.50, per million.
      actualCostMicroUsd: 640,
    });
    expect(row!.reservedCostMicroUsd).toBeGreaterThanOrEqual(640);
    expect(JSON.stringify(row)).not.toMatch(/nurse|BLS|certif/i);
  });

  it("records the second try for quotes as its own call", async () => {
    const { cookie, userId } = await newUser();
    anthropic.script(answers({ requirements: [requirement({ evidenceQuote: "Made up words" })] }), {
      answer: { quotes: [] },
    });
    await score(cookie, await fetched());
    // The rows come back in no set order.
    expect((await ledger(userId)).map((r) => [r.purpose, r.status]).sort()).toEqual([
      ["match", "settled"],
      ["match_retry", "settled"],
    ]);
  });

  it.each<[string, ScriptedReply, string, number | null]>([
    ["is released when Anthropic refuses the call", { status: 529 }, "released", null],
    ["counts the answer's cost when the answer is unusable", { answer: { nonsense: true } }, "settled", 800],
    ["counts the answer's cost when the answer is cut off", { stopReason: "max_tokens" }, "settled", 800],
    ["counts the answer's cost when the model declines", { stopReason: "refusal" }, "settled", 800],
  ])("%s, and says it failed", async (_what, reply, status, cost) => {
    const { cookie, userId } = await newUser();
    const id = await fetched();
    anthropic.script(reply);
    const { jobListing, refusal } = await score(cookie, id);
    expect(refusal).toBe("failed");
    expect(jobListing.match).toBeNull();
    const [row] = await ledger(userId);
    expect([row!.status, row!.actualCostMicroUsd]).toEqual([status, cost]);
    // Trying again works.
    anthropic.script(answers());
    expect((await score(cookie, id)).jobListing.match).not.toBeNull();
  });

  it("counts the whole reservation when no reply came, since the call may have run", async () => {
    const { cookie, userId } = await newUser();
    anthropic.script({ noReply: true });
    expect((await score(cookie, await fetched())).refusal).toBe("failed");
    const [row] = await ledger(userId);
    expect(row).toMatchObject({ status: "settled", actualCostMicroUsd: row!.reservedCostMicroUsd });
  });

  it("survives the account, with the link to it removed", async () => {
    const { cookie, userId } = await newUser();
    const id = await fetched();
    anthropic.script(answers());
    await score(cookie, id);
    await testDb.db.delete(users).where(eq(users.id, userId));
    const [row] = await testDb.db.select().from(aiUsage).where(eq(aiUsage.jobListingId, id));
    expect(row).toMatchObject({ userId: null, accountKind: "real", status: "settled" });
  });
});

describe("AI limits", () => {
  it("stops a User at their monthly limit, and starts again the next month", async () => {
    const { cookie, userId } = await newUser();
    const id = await fetched();
    await spent(999_900, { userId });
    const capped = await score(cookie, id);
    expect(capped).toMatchObject({ refusal: "capped", jobListing: { match: null } });
    expect(anthropic.calls).toHaveLength(0);

    // Last month's spending doesn't count.
    const lastMonth = new Date(clock.now());
    lastMonth.setUTCDate(0);
    await testDb.db.update(aiUsage).set({ at: lastMonth }).where(eq(aiUsage.userId, userId));
    anthropic.script(answers());
    expect((await score(cookie, id)).refusal).toBeNull();
  });

  it("uses the limit set for that User, and no one else's spending", async () => {
    const { cookie, userId } = await newUser();
    const other = await newUser();
    await spent(1_500_000, { userId });
    await testDb.db.update(users).set({ monthlyAiLimitMicroUsd: 3_000_000 }).where(eq(users.id, userId));
    anthropic.script(answers(), answers());
    expect((await score(cookie, await fetched())).refusal).toBeNull();
    expect((await score(other.cookie, await fetched())).refusal).toBeNull();
  });

  it("pauses for everyone at the app's $5, counting deleted accounts and demos", async () => {
    const { cookie } = await newUser();
    await spent(4_600_000, { userId: null });
    await spent(399_900, { userId: null, accountKind: "demo", purpose: "demo_live_match" });
    expect((await score(cookie, await fetched())).refusal).toBe("paused");
    expect(anthropic.calls).toHaveLength(0);
  });

  it("doesn't count released calls", async () => {
    const { cookie, userId } = await newUser();
    await spent(999_900, { userId, status: "released" });
    anthropic.script(answers());
    expect((await score(cookie, await fetched())).refusal).toBeNull();
  });

  it("lets only one of several calls at once take the last of the limit", async () => {
    const { cookie, userId } = await newUser();
    const ids = await Promise.all([fetched(), fetched(), fetched(), fetched()]);
    // Room for one call's reservation, not two: find its size from a first call.
    anthropic.script(answers());
    await score(cookie, await fetched());
    const [{ reservedCostMicroUsd: size, actualCostMicroUsd: cost }] = (await ledger(userId)) as [
      typeof aiUsage.$inferSelect,
    ];
    await spent(1_000_000 - cost! - Math.floor(size * 1.5), { userId });

    // The calls don't finish until all four have been decided.
    let finish!: (reply: ScriptedReply) => void;
    anthropic.script(new Promise<ScriptedReply>((resolve) => (finish = resolve)));
    const server = app();
    let refused = 0;
    const all = Promise.all(
      ids.map(async (id) => {
        const res = await request(server).post(`/api/job-listings/${id}/score`).set("Cookie", cookie);
        if ((res.body as ScoreResponse).refusal === "capped" && ++refused === 3) finish(answers());
        return (res.body as ScoreResponse).refusal;
      }),
    );
    expect((await all).sort()).toEqual(["capped", "capped", "capped", null]);
    expect(anthropic.calls).toHaveLength(2);
  });

  it.each<[string, ScriptedReply]>([
    ["out of credits", { status: 402 }],
    ["out of credits, the older way", { status: 400, message: "Your credit balance is too low" }],
    ["over its spend limit", { status: 429, errorCode: "enforced_spend_limit_reached" }],
    ["using a bad key", { status: 401 }],
  ])("shows scoring as paused when the app is %s", async (_why, reply) => {
    const { cookie, userId } = await newUser();
    anthropic.script(reply);
    expect((await score(cookie, await fetched())).refusal).toBe("paused");
    expect((await ledger(userId))[0]!.status).toBe("released");
  });

  it("shows scoring as paused without an Anthropic key", async () => {
    const { cookie } = await newUser();
    const keyless = createApp({
      db: testDb.db,
      clock,
      authSecret: TEST_AUTH_SECRET,
      demoSeed: FICTIONAL_DEMO_SEED,
      logger: testLogger,
    });
    const res = await request(keyless)
      .post(`/api/job-listings/${await fetched()}/score`)
      .set("Cookie", cookie);
    expect((res.body as ScoreResponse).refusal).toBe("paused");
  });

  it("reports this month's usage against the limit", async () => {
    const { cookie, userId } = await newUser();
    await spent(250_000, { userId });
    await spent(90_000, { userId, status: "released" });
    const res = await request(app()).get("/api/ai-usage").set("Cookie", cookie).expect(200);
    const now = clock.now();
    expect(res.body).toEqual({
      usedMicroUsd: 250_000,
      limitMicroUsd: 1_000_000,
      resetsAt: new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1)).toISOString(),
    } satisfies AiUsageResponse);
    expect((await request(app()).get("/api/ai-usage")).status).toBe(401);
  });
});

describe("Score this job in the demo", () => {
  // Fits the sample User.
  const forSam = () =>
    fetched({ title: "Junior Web Developer", locationText: "Remote (US)", workMode: "remote" });
  const reply = (): ScriptedReply => answers({ requirements: [] });
  const liveLeft = async (cookie: string) =>
    ((await request(app()).get("/api/demo").set("Cookie", cookie)).body as DemoStatusResponse)
      .liveMatchesLeft;

  it("scores a fetched Job Listing on the demo's own key, using one live Match", async () => {
    const { cookie, userId } = await newDemo();
    anthropic.script(reply());
    expect((await score(cookie, await forSam())).jobListing.match).not.toBeNull();
    expect(anthropic.calls.map((c) => c.account)).toEqual(["demo"]);
    expect(await liveLeft(cookie)).toBe(4);
    expect(await ledger(userId)).toMatchObject([{ accountKind: "demo", purpose: "demo_live_match" }]);
  });

  it("refuses sample and hand-added Job Listings", async () => {
    const { cookie, userId } = await newDemo();
    // Applications keep their own copies of Matches.
    await testDb.db.delete(applications).where(eq(applications.userId, userId));
    await testDb.db.delete(matches).where(eq(matches.userId, userId));
    const [sample] = await testDb.db
      .select()
      .from(jobListings)
      .where(eq(jobListings.kind, "sample"))
      .limit(1);
    const handAdded = await fetched({ kind: "hand_added", ownerUserId: userId });
    for (const id of [sample!.id, handAdded]) {
      expect((await score(cookie, id)).jobListing.unscored!.reason).toBe("not_in_demo");
    }
    expect(anthropic.calls).toHaveLength(0);
  });

  it("allows 5 per Demo Account, which Reset demo doesn't refill", async () => {
    const { cookie } = await newDemo();
    for (let i = 0; i < 5; i++) {
      anthropic.script(reply());
      expect((await score(cookie, await forSam())).refusal).toBeNull();
    }
    expect((await score(cookie, await forSam())).refusal).toBe("demo_used_up");
    await request(app()).post("/api/demo/reset").set("Cookie", cookie).expect(200);
    expect((await score(cookie, await forSam())).refusal).toBe("demo_used_up");
    expect(anthropic.calls).toHaveLength(5);
  });

  it("counts a second try for quotes as the same live Match, and a failed call as none", async () => {
    const { cookie } = await newDemo();
    anthropic.script(answers({ requirements: [requirement()] }), { answer: { quotes: [] } });
    await score(cookie, await forSam());
    expect(anthropic.calls).toHaveLength(2);
    expect(await liveLeft(cookie)).toBe(4);
    anthropic.script({ status: 500 });
    expect((await score(cookie, await forSam())).refusal).toBe("failed");
    expect(await liveLeft(cookie)).toBe(4);
  });

  it("uses one live Match for two requests at once, even the last one", async () => {
    const { cookie } = await newDemo();
    for (let i = 0; i < 4; i++) {
      anthropic.script(reply());
      await score(cookie, await forSam());
    }
    const id = await forSam();
    let send!: (r: ScriptedReply) => void;
    anthropic.script(new Promise<ScriptedReply>((resolve) => (send = resolve)));
    const first = score(cookie, id);
    await expect.poll(() => anthropic.calls.length).toBe(5);
    expect((await score(cookie, id)).refusal).toBe("in_progress");
    send(reply());
    expect((await first).jobListing.match).not.toBeNull();
    expect((await score(cookie, id)).jobListing.match).not.toBeNull();
    expect(await liveLeft(cookie)).toBe(0);
  });

  it("allows 10 per client address per day, across Demo Accounts", async () => {
    const address = freshClientAddress();
    const visitors = [await newDemo(), await newDemo(), await newDemo()];
    for (let i = 0; i < 10; i++) {
      anthropic.script(reply());
      expect((await score(visitors[i % 2]!.cookie, await forSam(), address)).refusal).toBeNull();
    }
    const third = visitors[2]!.cookie;
    expect((await score(third, await forSam(), address)).refusal).toBe("demo_address_limit");
    anthropic.script(reply());
    expect((await score(third, await forSam())).refusal).toBeNull();
  });

  it("doesn't let live Matches use up the address's new demos", async () => {
    const address = freshClientAddress();
    const { cookie } = await newDemo();
    for (let i = 0; i < 5; i++) {
      anthropic.script(reply());
      await score(cookie, await forSam(), address);
    }
    expect((await request(app()).post("/api/demo").set("X-Real-IP", address)).status).toBe(201);
  });

  it("pauses all demos at $0.50 a month, while Users carry on", async () => {
    const demo = await newDemo();
    const { cookie } = await newUser();
    await spent(499_900, { userId: null, accountKind: "demo", purpose: "demo_live_match" });
    expect((await score(demo.cookie, await forSam())).refusal).toBe("paused");
    anthropic.script(answers());
    expect((await score(cookie, await fetched())).refusal).toBeNull();
  });

  it("marks earlier Matches after a Profile edit, and not later ones", async () => {
    const STALE = "Scored before your Profile changed";
    const { cookie } = await newDemo();
    const [early, late] = [await forSam(), await forSam()];
    anthropic.script(reply());
    await score(cookie, early);
    expect((await open(cookie, early)).match!.warnings).toEqual([]);

    await request(app())
      .post("/api/profile/skills")
      .set("Cookie", cookie)
      .send({ name: "Svelte" })
      .expect(201);
    anthropic.script(reply());
    await score(cookie, late);

    expect((await open(cookie, early)).match!.warnings).toEqual([STALE]);
    expect((await open(cookie, late)).match!.warnings).toEqual([]);
    expect(JSON.stringify(anthropic.calls[1]!.params)).toContain("Svelte");
    const cards = (await feed(cookie)).jobListings;
    expect(cards.filter((c) => c.id !== late).every((c) => c.match!.warnings.includes(STALE))).toBe(true);
  });

  it("marks a Match whose Profile was edited while it was being scored", async () => {
    const { cookie } = await newDemo();
    const id = await forSam();
    let finish!: (r: ScriptedReply) => void;
    anthropic.script(new Promise<ScriptedReply>((resolve) => (finish = resolve)));
    const scoring = score(cookie, id);
    await expect.poll(() => anthropic.calls.length).toBe(1);
    clock.advance(1000);
    await request(app()).post("/api/profile/skills").set("Cookie", cookie).send({ name: "Elm" }).expect(201);
    finish(reply());
    expect((await scoring).jobListing.match!.warnings).toEqual(["Scored before your Profile changed"]);
  });
});
