import { createLogger, fetchAll } from "@ardua/core";
import { jobListings, pastedDescriptions, watchedCompanies } from "@ardua/core/schema";
import {
  createFakeClock,
  createFakeJobSources,
  createFakeUsaJobs,
  createTestDatabase,
  createUserWithSession,
  usaJobsResults,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type { JobListingsResponse, SavedSearch, SavedSearchesResponse } from "@ardua/shared";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { TEST_AUTH_SECRET, sessionCookieFor, startDemo, testLogger } from "./testing.ts";

let testDb: TestDatabase;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
let clock: ReturnType<typeof createFakeClock>;

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
beforeEach(() => {
  clock = createFakeClock(new Date());
});
// Fetched Job Listings are everyone's, so each test clears its own.
afterEach(async () => {
  await testDb.db.delete(jobListings).where(eq(jobListings.kind, "fetched"));
});

function app() {
  return createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    logger: testLogger,
  });
}

async function signIn() {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
  return { userId, cookie: sessionCookieFor(sessionToken) };
}

async function fetched(title: string, rest: Partial<typeof jobListings.$inferInsert> = {}) {
  await testDb.db
    .insert(jobListings)
    .values({ title, companyName: "Acme", postedAt: clock.now(), createdAt: clock.now(), ...rest });
}

// Keywords that can't be looked up in the index of words: each letter has an accent mark of its own,
// which no letter is written with. With slowToRead's Job Listings, they take over 3 seconds to read for.
const SLOW_KEYWORDS = Array.from({ length: 66 }, (_, i) => `${"qxz"[i % 3]}\u0303`).join(",");

// Job Listings whose descriptions take seconds to read through for SLOW_KEYWORDS.
async function slowToRead() {
  await testDb.db.$client.query(
    `insert into job_listings (title, company_name, description, posted_at, created_at)
     select 'Long read ' || n, 'Acme', repeat('lorem ipsum dolor sit amet ', 40000), $1, $1
     from generate_series(1, 30) as n`,
    [clock.now()],
  );
}

type Query = Record<string, string | string[]>;

async function feed(cookie: string, query: Query): Promise<JobListingsResponse> {
  const res = await request(app()).get("/api/job-listings").query(query).set("Cookie", cookie);
  expect(res.status).toBe(200);
  return res.body as JobListingsResponse;
}

async function titles(cookie: string, query: Query) {
  return (await feed(cookie, query)).jobListings.map((j) => j.title).sort();
}

describe("searching Job Listings", () => {
  it("finds keywords in titles, companies, and descriptions, as whole words in any case", async () => {
    const { cookie } = await signIn();
    await fetched("Registered Nurse");
    await fetched("Accountant", { companyName: "Nurse Staffing" });
    await fetched("Care Lead", { description: "You will supervise nurses." });
    await fetched("Nursery Worker");

    expect(await titles(cookie, { keywords: "NURSE" })).toEqual([
      "Accountant",
      "Care Lead",
      "Registered Nurse",
    ]);
    expect(await titles(cookie, { keywords: "nurses" })).toContain("Registered Nurse");
  });

  it("reads commas between keywords as or", async () => {
    const { cookie } = await signIn();
    await fetched("Welder");
    await fetched("Plumber");
    await fetched("Baker");

    expect(await titles(cookie, { keywords: "welder, plumber" })).toEqual(["Plumber", "Welder"]);
  });

  it("needs every word of a phrase, and ignores ones scattered through a description", async () => {
    const { cookie } = await signIn();
    await fetched("Software Engineer");
    await fetched("Engineer II", { description: "Build software." });
    await fetched("Account Executive", { description: "Sell software to every engineer you meet." });
    await fetched("Recruiter", { description: "Hire a software engineer a week." });
    await fetched("Civil Engineer");

    expect(await titles(cookie, { keywords: "software engineer" })).toEqual([
      "Engineer II",
      "Recruiter",
      "Software Engineer",
    ]);
  });

  it("takes hyphens and symbols as typed, or near enough", async () => {
    const { cookie } = await signIn();
    await fetched("Full Stack Developer");
    await fetched("C++ Developer");
    await fetched("C Developer");

    expect(await titles(cookie, { keywords: "full-stack" })).toEqual(["Full Stack Developer"]);
    expect(await titles(cookie, { keywords: "c++" })).toEqual(["C++ Developer"]);
    expect(await titles(cookie, { keywords: "C" })).toEqual(["C Developer"]);
    expect(await titles(cookie, { keywords: "(.*" })).toEqual([]);
  });

  it("finds words joined by symbols, and words in any alphabet", async () => {
    const { cookie } = await signIn();
    await fetched("Backend Developer", { description: "We use Node.js and C#." });
    await fetched("C Developer", { description: "Some .NET too." });
    await fetched("Café Manager");
    await fetched("Fullstack Developer");

    expect(await titles(cookie, { keywords: "node.js" })).toEqual(["Backend Developer"]);
    expect(await titles(cookie, { keywords: "c#" })).toEqual(["Backend Developer"]);
    expect(await titles(cookie, { keywords: "c" })).toEqual(["C Developer"]);
    expect(await titles(cookie, { keywords: ".net" })).toEqual(["C Developer"]);
    expect(await titles(cookie, { keywords: "CAFÉ" })).toEqual(["Café Manager"]);
    expect(await titles(cookie, { keywords: "full-stack developer" })).toEqual(["Fullstack Developer"]);
  });

  it("finds words with many hyphens, as typed or spaced out", async () => {
    const { cookie } = await signIn();
    await fetched("Day-to-day-on-call Nurse");
    await fetched("Charge Nurse", { description: "You will cover day to day on call shifts." });
    await fetched("Day Nurse", { description: "No on call, day to day." });

    expect(await titles(cookie, { keywords: "day-to-day-on-call" })).toEqual([
      "Charge Nurse",
      "Day-to-day-on-call Nurse",
    ]);
  });

  it("ignores a word over 100 characters, which no Job Listing says", async () => {
    const { cookie } = await signIn();
    await fetched("Registered Nurse");
    await fetched("Accountant");

    expect(await titles(cookie, { keywords: `nurse ${"x".repeat(101)}` })).toEqual(["Registered Nurse"]);
    expect(await titles(cookie, { keywords: "x".repeat(101) })).toEqual([]);
  });

  it("finds accented and non-English words in any case, with their accents as typed", async () => {
    const { cookie } = await signIn();
    await fetched("Café Manager");
    await fetched("Bar Lead", { companyName: "CAFÉ NOIR" });
    await fetched("Supervisor", { description: "You will run two cafés." });
    await fetched("Cafe Cook");
    await fetched("Инженер-программист");
    await fetched("Pastry Chef", { description: "Our crème brûlée is famous." });
    await fetched("Line Cook", { description: "Crème fraîche, then brûlée." });

    expect(await titles(cookie, { keywords: "café" })).toEqual(["Bar Lead", "Café Manager", "Supervisor"]);
    expect(await titles(cookie, { keywords: "CAFÉS" })).toEqual(["Bar Lead", "Café Manager", "Supervisor"]);
    expect(await titles(cookie, { keywords: "cafe" })).toEqual(["Cafe Cook"]);
    expect(await titles(cookie, { keywords: "инженер" })).toEqual(["Инженер-программист"]);
    expect(await titles(cookie, { keywords: "ИНЖЕНЕР ПРОГРАММИСТ" })).toEqual(["Инженер-программист"]);
    expect(await titles(cookie, { keywords: "crème brûlée" })).toEqual(["Pastry Chef"]);
    expect(await titles(cookie, { keywords: "naïve, crème" })).toEqual(["Line Cook", "Pastry Chef"]);
  });

  it("gives up on a search after 3 seconds, saying it's too broad", async () => {
    const { cookie } = await signIn();
    await fetched("Registered Nurse");
    // Something else holds the Job Listings, so the search waits as long as it's allowed to.
    const holder = await testDb.db.$client.connect();
    await holder.query("begin; lock table job_listings in access exclusive mode");
    try {
      const started = Date.now();
      const res = await request(app())
        .get("/api/job-listings")
        .query({ keywords: "nurse" })
        .set("Cookie", cookie);
      expect(res.status).toBe(422);
      expect(res.body).toEqual({ error: "This search is too broad. Try fewer or simpler words." });
      expect(Date.now() - started).toBeGreaterThanOrEqual(3000);
    } finally {
      await holder.query("rollback");
      holder.release();
    }
    expect(await titles(cookie, { keywords: "nurse" })).toEqual(["Registered Nurse"]);
  }, 15_000);

  it("finds words in a description the viewer pasted, and no one else", async () => {
    const { cookie, userId } = await signIn();
    const other = await signIn();
    const [listing] = await testDb.db
      .insert(jobListings)
      .values({ title: "Analyst", companyName: "Acme", postedAt: clock.now(), createdAt: clock.now() })
      .returning();
    await testDb.db
      .insert(pastedDescriptions)
      .values({ userId, jobListingId: listing!.id, description: "Forecast demand.", pastedAt: clock.now() });

    expect(await titles(cookie, { keywords: "demand" })).toEqual(["Analyst"]);
    expect(await titles(cookie, { keywords: "analyst demand" })).toEqual(["Analyst"]);
    expect(await titles(other.cookie, { keywords: "demand" })).toEqual([]);
  });

  it("finds a description's new words once it's edited", async () => {
    const { cookie } = await signIn();
    await fetched("Analyst", { description: "Forecast demand." });
    await testDb.db.update(jobListings).set({ description: "Forecast supply." });

    expect(await titles(cookie, { keywords: "supply" })).toEqual(["Analyst"]);
    expect(await titles(cookie, { keywords: "demand" })).toEqual([]);
  });

  it("finds a place by city and state, state, or remote", async () => {
    const { cookie } = await signIn();
    const at = (locationText: string, workMode: "remote" | "on_site" | null = "on_site") =>
      fetched(locationText, { locationText, workMode });
    await at("Columbus, OH");
    await at("Cleveland, Ohio");
    await at("Columbus, GA or Macon, GA");
    await at("Columbus");
    await at("Remote (US)", "remote");
    await at("United States", "remote");
    await at("Charleston, West Virginia");
    await at("Richmond, Virginia");

    expect(await titles(cookie, { place: "Columbus, OH" })).toEqual(["Columbus", "Columbus, OH"]);
    expect(await titles(cookie, { place: "columbus ohio" })).toEqual(["Columbus", "Columbus, OH"]);
    expect(await titles(cookie, { place: "Ohio" })).toEqual(["Cleveland, Ohio", "Columbus, OH"]);
    expect(await titles(cookie, { place: "Virginia" })).toEqual(["Richmond, Virginia"]);
    expect(await titles(cookie, { place: "Remote (US)" })).toEqual(["Remote (US)", "United States"]);
    expect(await titles(cookie, { place: ["Cleveland, OH", "Macon"] })).toEqual([
      "Cleveland, Ohio",
      "Columbus, GA or Macon, GA",
    ]);
    expect(await titles(cookie, { place: "Anywhere" })).toHaveLength(8);
  });

  it("keeps to the work modes asked for, counting an unstated one as anything but remote", async () => {
    const { cookie } = await signIn();
    await fetched("Remote", { workMode: "remote" });
    await fetched("Hybrid", { workMode: "hybrid" });
    await fetched("On-site", { workMode: "on_site" });
    await fetched("Unstated", { locationText: "Dayton, OH" });
    await fetched("Remote in words", { locationText: "Remote, US" });

    expect(await titles(cookie, { workMode: "remote" })).toEqual(["Remote", "Remote in words"]);
    expect(await titles(cookie, { workMode: ["hybrid", "on_site"] })).toEqual([
      "Hybrid",
      "On-site",
      "Unstated",
    ]);
  });

  it("keeps to Job Listings posted within the days asked for", async () => {
    const { cookie } = await signIn();
    await fetched("Recent", { postedAt: new Date(clock.now().getTime() - 6 * DAY_MS) });
    await fetched("Old", { postedAt: new Date(clock.now().getTime() - 8 * DAY_MS) });

    expect(await titles(cookie, { postedWithin: "7" })).toEqual(["Recent"]);
  });

  it("finds unscored Job Listings, which the feed leaves out, and says when they were fetched", async () => {
    const { cookie } = await signIn();
    await fetched("Welder");

    expect(await titles(cookie, {})).toEqual([]);
    const found = await feed(cookie, { keywords: "welder" });
    expect(found.jobListings).toMatchObject([
      { match: null, source: { fetchedAt: clock.now().toISOString() } },
    ]);
    expect(found.counts).toEqual({ "for-you": 1, new: 1, "not-for-you": 0 });
  });

  it("searches sample and fetched Job Listings in the demo, ranked ones first", async () => {
    const cookie = await startDemo(app());
    await fetched("Junior Software Engineer, Real");

    const { jobListings: found } = await feed(cookie, { keywords: "junior software engineer" });
    expect(found.map((j) => j.title)).toContain("Junior Software Engineer");
    expect(found.find((j) => j.title === "Junior Software Engineer")!.source).toBeNull();
    expect(found.at(-1)).toMatchObject({ title: "Junior Software Engineer, Real", match: null });
    expect(found.at(-1)!.source).not.toBeNull();
  });

  it("never finds sample Job Listings, or another User's hand-added ones, for a real User", async () => {
    await startDemo(app());
    const alex = await signIn();
    const blair = await signIn();
    await fetched("Alex's Welder", { kind: "hand_added", ownerUserId: alex.userId });

    expect(await titles(alex.cookie, { keywords: "welder" })).toEqual(["Alex's Welder"]);
    expect(await titles(blair.cookie, { keywords: "welder" })).toEqual([]);
    expect(await titles(blair.cookie, { keywords: "developer" })).toEqual([]);
  });

  it("leaves out a Job Listing the viewer hid", async () => {
    const { cookie } = await signIn();
    await fetched("Welder");
    const [welder] = (await feed(cookie, { keywords: "welder" })).jobListings;
    await request(app()).put(`/api/job-listings/${welder!.id}/hidden`).set("Cookie", cookie);

    expect(await titles(cookie, { keywords: "welder" })).toEqual([]);
  });

  it("rejects criteria that are too long or unknown with 400", async () => {
    const { cookie } = await signIn();
    for (const query of [{ keywords: "x".repeat(201) }, { workMode: "moon" }, { postedWithin: "0" }]) {
      const res = await request(app()).get("/api/job-listings").query(query).set("Cookie", cookie);
      expect(res.status).toBe(400);
    }
  });
});

const WELDING = { name: "Welding", keywords: "welder", places: [], workModes: [], postedWithinDays: null };

function send(method: "post" | "put" | "delete", cookie: string, path: string, body?: object) {
  return request(app())[method](`/api/saved-searches${path}`).set("Cookie", cookie).send(body);
}

async function create(cookie: string, body: object = WELDING): Promise<SavedSearch> {
  const res = await send("post", cookie, "", body);
  expect(res.status).toBe(201);
  return res.body as SavedSearch;
}

async function list(cookie: string): Promise<SavedSearchesResponse> {
  const res = await request(app()).get("/api/saved-searches").set("Cookie", cookie);
  expect(res.status).toBe(200);
  return res.body as SavedSearchesResponse;
}

describe("Saved Searches", () => {
  it("creates, edits, and deletes one", async () => {
    const { cookie } = await signIn();

    const made = await create(cookie);
    expect((await list(cookie)).savedSearches).toEqual([
      { ...WELDING, id: made.id, newCount: 0, tooBroad: false, usaJobsNewestOnly: false },
    ]);

    const edited = {
      ...WELDING,
      name: "Metal",
      places: ["Ohio"],
      workModes: ["on_site"],
      postedWithinDays: 7,
    };
    expect((await send("put", cookie, `/${made.id}`, edited)).status).toBe(200);
    expect((await list(cookie)).savedSearches).toEqual([
      { ...edited, id: made.id, newCount: 0, tooBroad: false, usaJobsNewestOnly: false },
    ]);

    expect((await send("delete", cookie, `/${made.id}`)).status).toBe(200);
    expect((await list(cookie)).savedSearches).toEqual([]);
  });

  it("shows the Job Listings that fit it", async () => {
    const { cookie } = await signIn();
    await fetched("Welder");
    await fetched("Baker");
    const { id } = await create(cookie);

    expect(await titles(cookie, { savedSearch: id })).toEqual(["Welder"]);
  });

  it("counts what arrived since it was last opened", async () => {
    const { cookie } = await signIn();
    await fetched("Welder before saving");
    const { id } = await create(cookie);
    clock.advance(HOUR_MS);
    await fetched("Welder");
    await fetched("Welder, posted long ago", { postedAt: new Date(clock.now().getTime() - 30 * DAY_MS) });
    await fetched("Baker");
    clock.advance(HOUR_MS);

    expect((await list(cookie)).savedSearches[0]!.newCount).toBe(2);
    const opened = await send("post", cookie, `/${id}/view`);
    expect(opened.body).toMatchObject({ id, newCount: 2 });
    expect((await list(cookie)).savedSearches[0]!.newCount).toBe(0);
  });

  it("doesn't count a Job Listing the User added by hand as new", async () => {
    const { userId, cookie } = await signIn();
    await create(cookie);
    clock.advance(HOUR_MS);
    await fetched("Welder", { kind: "hand_added", ownerUserId: userId });

    expect((await list(cookie)).savedSearches[0]!.newCount).toBe(0);
  });

  it("says when Job Listings were last fetched", async () => {
    const { cookie } = await signIn();
    expect((await list(cookie)).lastCheckedAt).toBeNull();

    const sources = createFakeJobSources();
    sources.answer("acme", { json: { jobs: [] } });
    await testDb.db
      .insert(watchedCompanies)
      .values({ provider: "greenhouse", board: "acme", companyName: "Acme" });
    await fetchAll({
      db: testDb.db,
      clock,
      fetcher: sources.fetcher,
      wait: async () => {},
      logger: createLogger(() => {}),
      runUrl: null,
    });
    const fetchedAt = clock.now().toISOString();
    clock.advance(HOUR_MS);

    // Even a fetch that found nothing new.
    expect((await list(cookie)).lastCheckedAt).toBe(fetchedAt);
  });

  it("says when USAJobs had more than the newest 500", async () => {
    const { cookie } = await signIn();
    const { id } = await create(cookie, { ...WELDING, keywords: "welder, smith" });
    await create(cookie, { ...WELDING, keywords: "baker" });
    const usaJobs = createFakeUsaJobs();
    const fetchWith = (total: number) => {
      usaJobs.answer((p) => usaJobsResults([], p.PositionTitle === "smith" ? total : 500));
      return fetchAll({
        db: testDb.db,
        clock,
        fetcher: usaJobs.fetcher,
        wait: async () => {},
        logger: createLogger(() => {}),
        runUrl: null,
        usaJobs: { apiKey: "test-key", email: "owner@example.com" },
      });
    };
    const flags = async () => (await list(cookie)).savedSearches.map((s) => s.usaJobsNewestOnly);

    await fetchWith(501);
    expect((await flags()).sort()).toEqual([false, true]);
    expect((await send("post", cookie, `/${id}/view`)).body).toMatchObject({ usaJobsNewestOnly: true });
    // A Demo Account's searches don't reach USAJobs.
    const demo = await startDemo(app());
    expect((await create(demo, { ...WELDING, keywords: "smith" })).usaJobsNewestOnly).toBe(false);

    await fetchWith(500);
    expect(await flags()).toEqual([false, false]);
  });

  it("starts the demo with two, whose sample Job Listings count as new", async () => {
    const { savedSearches } = await list(await startDemo(app()));

    expect(savedSearches.map((s) => s.name)).toEqual(["Columbus area", "Junior web dev, remote"]);
    for (const s of savedSearches) expect(s.newCount).toBeGreaterThan(0);
  });

  it("keeps each account's to itself", async () => {
    const alex = await signIn();
    const blair = await signIn();
    const { id } = await create(alex.cookie);

    expect((await list(blair.cookie)).savedSearches).toEqual([]);
    for (const res of [
      await send("put", blair.cookie, `/${id}`, { ...WELDING, name: "Mine now" }),
      await send("delete", blair.cookie, `/${id}`),
      await send("post", blair.cookie, `/${id}/view`),
      await send("post", blair.cookie, `/not-an-id/view`),
      await request(app()).get(`/api/job-listings?savedSearch=${id}`).set("Cookie", blair.cookie),
    ]) {
      expect(res.status).toBe(404);
    }
    expect((await list(alex.cookie)).savedSearches).toMatchObject([{ name: "Welding" }]);
  });

  it("needs a signed-in account", async () => {
    expect((await request(app()).get("/api/saved-searches")).status).toBe(401);
    expect((await request(app()).post("/api/saved-searches").send(WELDING)).status).toBe(401);
  });

  it("rejects one without criteria, or with text that's too long", async () => {
    const cookie = await startDemo(app());
    for (const bad of [
      { ...WELDING, keywords: " " },
      { ...WELDING, name: "" },
      { ...WELDING, name: "x".repeat(81) },
      { ...WELDING, keywords: "x".repeat(201) },
      { ...WELDING, places: ["x".repeat(101)] },
      { ...WELDING, places: Array.from({ length: 11 }, (_, i) => `Town ${i}`) },
    ]) {
      expect((await send("post", cookie, "", bad)).status).toBe(400);
    }
  });

  it("counts each on its own, saying which is too broad to count", async () => {
    const { cookie } = await signIn();
    const ohio = await create(cookie, { ...WELDING, name: "Ohio", keywords: "", places: ["Ohio"] });
    const slow = await create(cookie, { ...WELDING, name: "Slow", keywords: SLOW_KEYWORDS });
    clock.advance(HOUR_MS);
    await fetched("Welder", { locationText: "Columbus, OH" });
    await slowToRead();

    const started = Date.now();
    const { savedSearches } = await list(cookie);
    expect(savedSearches).toEqual([
      expect.objectContaining({ id: ohio.id, newCount: 1, tooBroad: false }),
      expect.objectContaining({ id: slow.id, newCount: 0, tooBroad: true }),
    ]);
    expect(Date.now() - started).toBeGreaterThanOrEqual(3000);

    // Opening it says so too, and its Job Listings can't be shown.
    const opened = await send("post", cookie, `/${slow.id}/view`);
    expect(opened.body).toMatchObject({ newCount: 0, tooBroad: true });
    const feedRes = await request(app())
      .get(`/api/job-listings?savedSearch=${slow.id}`)
      .set("Cookie", cookie);
    expect(feedRes.status).toBe(422);
  }, 60_000);

  it("stops a Demo Account at 20, however fast they're added", async () => {
    const demo = await startDemo(app());
    const statuses = await Promise.all(
      Array.from({ length: 21 }, async () => (await send("post", demo, "", WELDING)).status),
    );
    // The demo starts with two.
    expect(statuses.filter((s) => s === 201)).toHaveLength(18);
    expect(statuses.filter((s) => s === 422)).toHaveLength(3);
  });

  it("stops a real User at 25, however fast they're added, until they delete one", async () => {
    const { cookie } = await signIn();
    for (let i = 0; i < 20; i++) await create(cookie);
    const answers = await Promise.all(Array.from({ length: 7 }, () => send("post", cookie, "", WELDING)));
    expect(answers.filter((res) => res.status === 201)).toHaveLength(5);
    const refused = answers.filter((res) => res.status === 422);
    expect(refused).toHaveLength(2);
    expect(refused[0]!.body).toEqual({
      error: "You can keep up to 25 Saved Searches. Delete one to save another.",
      code: "saved_search_limit",
    });

    const [first] = (await list(cookie)).savedSearches;
    expect((await send("delete", cookie, `/${first!.id}`)).status).toBe(200);
    await create(cookie);
    expect((await list(cookie)).savedSearches).toHaveLength(25);
  });
});
