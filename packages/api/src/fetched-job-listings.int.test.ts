import { createLogger, fetchAll } from "@ardua/core";
import { aiUsage, matches, watchedCompanies, jobListings } from "@ardua/core/schema";
import {
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  createUserWithSession,
  greenhouseJob,
  leverJob,
  type TestDatabase,
} from "@ardua/core/testing";
import type { FetchStatusResponse, HowItWorksResponse, JobDetails } from "@ardua/shared";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, TEST_AUTH_SECRET, testLogger } from "./testing.ts";

// What people see of the fetch run: fetched Job Listings in the app, and How it works.

const HOUR_MS = 60 * 60 * 1000;
let testDb: TestDatabase;
let clock: ReturnType<typeof createFakeClock>;
let sources: ReturnType<typeof createFakeJobSources>;

beforeEach(async () => {
  testDb = await createTestDatabase();
  clock = createFakeClock(new Date("2026-12-10T06:17:00Z"));
  sources = createFakeJobSources();
});
afterEach(async () => {
  await testDb.destroy();
});

const app = () => createApp({ db: testDb.db, clock, authSecret: TEST_AUTH_SECRET, logger: testLogger });

const watch = (board: string) =>
  testDb.db.insert(watchedCompanies).values({ provider: "greenhouse", board, companyName: "Acme" });

const fetchNow = () =>
  fetchAll({
    db: testDb.db,
    clock,
    fetcher: sources.fetcher,
    wait: async () => {},
    logger: createLogger(() => {}),
    runUrl: "https://github.com/example/runs/1",
  });

// A signed-in User, with a Match for the Job Listing of this title.
async function userWithMatch(title: string) {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
  const [job] = await testDb.db.select().from(jobListings).where(eq(jobListings.title, title));
  await testDb.db.insert(matches).values({
    userId,
    jobListingId: job!.id,
    label: "good",
    isTargetRole: true,
    missedMustHaves: 0,
    hasConflict: false,
    checklistVersion: 1,
    checklist: { summary: "", location: "ok", locationQuote: "", requirements: [] } as never,
    scoredAt: clock.now(),
  });
  return { id: job!.id, cookie: sessionCookieFor(sessionToken) };
}

const get = (path: string, cookie = "") => request(app()).get(path).set("Cookie", cookie);

describe("a fetched Job Listing in the app", () => {
  it("shows where it was found and when, and says to check a location it doesn't give", async () => {
    await watch("acme");
    sources.answer("acme", { json: { jobs: [greenhouseJob(1, { location: { name: "Flexible" } })] } });
    await fetchNow();
    const { id, cookie } = await userWithMatch("Engineer 1");

    const res = await get(`/api/job-listings/${id}`, cookie);

    expect(res.body as JobDetails).toMatchObject({
      title: "Engineer 1",
      companyName: "Acme",
      description: "Build things.",
      checkLocation: true,
      sources: [
        {
          provider: "greenhouse",
          url: "https://boards.greenhouse.io/acme/jobs/1",
          lastSeenAt: clock.now().toISOString(),
        },
      ],
    });
    const feed = await get("/api/job-listings", cookie);
    expect(feed.body.jobListings).toMatchObject([{ id, checkLocation: true }]);
  });

  it("says on its card which Job Source it's from, when it was last there, and the original", async () => {
    await watch("acme");
    sources.answer("acme", { json: { jobs: [greenhouseJob(1), greenhouseJob(2)] } });
    await fetchNow();
    clock.advance(6 * HOUR_MS);
    await fetchNow();
    const { id, cookie } = await userWithMatch("Engineer 1");

    const source = {
      name: "Greenhouse",
      url: "https://boards.greenhouse.io/acme/jobs/1",
      fetchedAt: clock.now().toISOString(),
    };
    expect((await get("/api/job-listings", cookie)).body.jobListings).toMatchObject([{ id, source }]);
    // And when a search finds it without a Match.
    const found = await get("/api/job-listings?keywords=engineer", cookie);
    expect(found.body.jobListings).toContainEqual(
      expect.objectContaining({
        title: "Engineer 2",
        match: null,
        source: { ...source, url: "https://boards.greenhouse.io/acme/jobs/2" },
      }),
    );
  });

  it("is shown once when several Job Sources have it, with a link to each", async () => {
    const id = "Same Job";
    await watch("acme");
    sources.answer("acme", { json: { jobs: [greenhouseJob(1, { title: id })] } });
    await fetchNow();
    await testDb.db
      .insert(watchedCompanies)
      .values({ provider: "lever", board: "acme-lever", companyName: "ACME, Inc." });
    sources.answer("acme-lever", { json: [leverJob("b", { text: id })] });
    clock.advance(HOUR_MS);
    await fetchNow();
    const { cookie, id: jobListingId } = await userWithMatch(id);

    expect((await get("/api/job-listings", cookie)).body.jobListings).toMatchObject([{ id: jobListingId }]);
    const details = (await get(`/api/job-listings/${jobListingId}`, cookie)).body as JobDetails;
    expect(details.sources.map((s) => [s.provider, s.url])).toEqual([
      ["greenhouse", "https://boards.greenhouse.io/acme/jobs/1"],
      ["lever", "https://jobs.lever.co/acme/b"],
    ]);
  });

  it.each(["Remote", "Austin, TX"])("doesn't say to check the location %j", async (name) => {
    await watch("acme");
    sources.answer("acme", { json: { jobs: [greenhouseJob(1, { location: { name } })] } });
    await fetchNow();
    const { id, cookie } = await userWithMatch("Engineer 1");

    expect((await get(`/api/job-listings/${id}`, cookie)).body.checkLocation).toBe(false);
  });

  it("leaves the feed once closed, but stays with an Application", async () => {
    await watch("acme");
    sources.answer("acme", { json: { jobs: [greenhouseJob(1)] } });
    await fetchNow();
    const saver = await userWithMatch("Engineer 1");
    const other = await userWithMatch("Engineer 1");
    await request(app())
      .post("/api/applications")
      .set("Cookie", saver.cookie)
      .send({ jobListingId: saver.id })
      .expect(201);

    sources.answer("acme", { json: { jobs: [] } });
    await fetchNow();
    await fetchNow();

    for (const { cookie } of [saver, other]) {
      const feed = await get("/api/job-listings", cookie);
      expect(feed.body).toMatchObject({ jobListings: [], counts: { "for-you": 0, new: 0 } });
    }
    expect((await get(`/api/job-listings/${other.id}`, other.cookie)).status).toBe(404);
    expect((await get(`/api/job-listings/${saver.id}`, saver.cookie)).status).toBe(200);
    const applications = await get("/api/applications", saver.cookie);
    expect(applications.body.applications).toMatchObject([{ jobListing: { title: "Engineer 1" } }]);
  });
});

describe("GET /api/how-it-works", () => {
  const stats = async () => (await get("/api/how-it-works").expect(200)).body as HowItWorksResponse;

  it("says nothing has been fetched yet, to anyone", async () => {
    expect(await stats()).toEqual({
      lastFetch: null,
      overdue: false,
      activeJobListings: 0,
      newToday: 0,
      matchesThisMonth: 0,
      sources: expect.arrayContaining([
        { provider: "greenhouse", companies: 0, active: 0, newToday: 0, failedBoards: 0 },
        { provider: "lever", companies: 0, active: 0, newToday: 0, failedBoards: 0 },
        { provider: "ashby", companies: 0, active: 0, newToday: 0, failedBoards: 0 },
      ]),
      cutOffCompanies: [],
    });
  });

  it("counts Job Listings per source, and the Matches scored this month", async () => {
    for (const board of ["a", "b", "c", "d"]) await watch(board);
    sources.answer("a", { json: { jobs: [greenhouseJob(1), greenhouseJob(2)] } });
    for (const board of ["b", "c"]) sources.answer(board, { json: { jobs: [] } });
    await fetchNow();
    clock.advance(25 * HOUR_MS);
    sources.answer("a", { json: { jobs: [greenhouseJob(1), greenhouseJob(2), greenhouseJob(3)] } });
    await fetchNow();

    const call = { accountKind: "real", model: "m", reservedCostMicroUsd: 1 } as const;
    await testDb.db.insert(aiUsage).values([
      { ...call, purpose: "match", status: "settled", at: clock.now() },
      { ...call, purpose: "demo_live_match", status: "settled", at: clock.now() },
      { ...call, purpose: "match", status: "released", at: clock.now() },
      { ...call, purpose: "match_retry", status: "settled", at: clock.now() },
      { ...call, purpose: "match", status: "settled", at: new Date("2026-11-30T23:00:00Z") },
    ]);

    expect(await stats()).toEqual({
      lastFetch: { at: clock.now().toISOString(), runUrl: "https://github.com/example/runs/1" },
      overdue: false,
      activeJobListings: 3,
      newToday: 1,
      matchesThisMonth: 2,
      sources: expect.arrayContaining([
        { provider: "greenhouse", companies: 4, active: 3, newToday: 1, failedBoards: 1 },
      ]),
      cutOffCompanies: [],
    });
  });

  it("names the companies whose boards are cut off", async () => {
    await watch("acme");
    sources.answer("acme", { json: { jobs: Array.from({ length: 2001 }, (_, i) => greenhouseJob(i + 1)) } });
    await fetchNow();

    expect(await stats()).toMatchObject({ activeJobListings: 2000, cutOffCompanies: ["Acme"] });
  });

  it("doesn't count sample or hand-added Job Listings", async () => {
    await request(app()).post("/api/demo").set("X-Real-IP", "10.1.1.1").expect(201);

    expect((await stats()).activeJobListings).toBe(0);
  });
});

describe("GET /api/fetch-status", () => {
  const status = async () => (await get("/api/fetch-status").expect(200)).body as FetchStatusResponse;

  it("is overdue once the last fetch is over 24 hours old", async () => {
    expect(await status()).toEqual({ lastFetchedAt: null, overdue: false });
    await watch("acme");
    sources.answer("acme", { json: { jobs: [] } });
    await fetchNow();
    const lastFetchedAt = clock.now().toISOString();

    clock.advance(24 * HOUR_MS);
    expect(await status()).toEqual({ lastFetchedAt, overdue: false });

    // A fetch that got nothing from anywhere isn't one.
    sources.answer("acme", { status: 404 });
    await fetchNow();
    clock.advance(HOUR_MS);
    expect(await status()).toEqual({ lastFetchedAt, overdue: true });
  });
});
