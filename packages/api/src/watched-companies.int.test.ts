import { jobListings, jobListingSources, users, watchedCompanies } from "@ardua/core/schema";
import {
  ashbyJob,
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  createUserWithSession,
  greenhouseJob,
  leverJob,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import { createLogger } from "@ardua/core";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET } from "./testing.ts";

// Users adding Watched Companies, with Greenhouse, Lever and Ashby faked.

let testDb: TestDatabase;
let clock: ReturnType<typeof createFakeClock>;
let sources: ReturnType<typeof createFakeJobSources>;
let cookie: string;
let userId: string;
let logs: string[];

beforeEach(async () => {
  testDb = await createTestDatabase();
  clock = createFakeClock(new Date("2026-12-11T06:17:00Z"));
  sources = createFakeJobSources();
  logs = [];
  ({ userId, cookie } = await signIn());
});
afterEach(async () => {
  await testDb.destroy();
});

async function signIn(email?: string) {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock, email ? { email } : {});
  return { userId, cookie: sessionCookieFor(sessionToken) };
}

const app = () =>
  createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    jobSourceFetcher: sources.fetcher,
    // Kept for the log tests, and still printed so a failing test shows its errors.
    logger: createLogger(
      (line) => {
        logs.push(line);
        console.log(line);
      },
      { codedErrorMessages: true },
    ),
  });
const logged = (event: string) =>
  logs.map((line) => JSON.parse(line) as Record<string, unknown>).filter((l) => l.event === event);
const list = (as = cookie) => request(app()).get("/api/watched-companies").set("Cookie", as);
const find = (query: string, as = cookie) =>
  request(app()).post("/api/watched-companies/find").set("Cookie", as).send({ query });
const add = (board: string, as = cookie, provider = "lever") =>
  request(app())
    .post("/api/watched-companies")
    .set("Cookie", as)
    .send({ provider, board, companyName: "Acme Robotics" });

const rows = () => testDb.db.select().from(watchedCompanies).orderBy(watchedCompanies.board);

// Companies there already, that nobody added.
const watch = (count: number, overrides: Partial<typeof watchedCompanies.$inferInsert> = {}) =>
  testDb.db.insert(watchedCompanies).values(
    Array.from({ length: count }, (_, i) => ({
      provider: "ashby" as const,
      board: `company${i}`,
      companyName: `Company ${i}`,
      ...overrides,
    })),
  );

describe("finding a company", () => {
  it.each([
    ["https://boards.greenhouse.io/acme/jobs/7?gh_src=x", "greenhouse"],
    ["job-boards.greenhouse.io/acme", "greenhouse"],
    ["https://boards.greenhouse.io/embed/job_board?for=acme", "greenhouse"],
    ["https://jobs.lever.co/acme", "lever"],
    ["jobs.ashbyhq.com/acme/some-id", "ashby"],
  ])("by the link %s", async (link, provider) => {
    const answers = {
      greenhouse: { jobs: [greenhouseJob(1), greenhouseJob(2, { location: { name: "Berlin, Germany" } })] },
      lever: [leverJob("1")],
      ashby: { jobs: [ashbyJob("1")] },
    };
    sources.answer("acme", { json: answers[provider as keyof typeof answers] });
    sources.answer("acme name", { json: { name: "Acme Robotics" } });
    const { body } = await find(link).expect(200);
    expect(body).toEqual({
      boards: [
        {
          provider,
          board: "acme",
          companyName: provider === "greenhouse" ? "Acme Robotics" : "Acme",
          jobListings: 1,
          sampleTitles: ["Engineer 1"],
          alreadyWatched: false,
        },
      ],
      problem: null,
    });
    // Looking adds nothing.
    expect(await rows()).toEqual([]);
  });

  it("by its name, guessing what its board is called", async () => {
    sources.answer("acme-robotics", { json: [leverJob("1")] });
    const { body } = await find("Acme Robotics, Inc.").expect(200);
    expect(body.problem).toBeNull();
    expect(body.boards).toMatchObject([
      { provider: "lever", board: "acme-robotics", companyName: "Acme Robotics, Inc." },
    ]);
  });

  it("says when there's none, the site isn't supported, or it can't be reached", async () => {
    expect((await find("Acme").expect(200)).body).toEqual({ boards: [], problem: "not_found" });
    expect((await find("jobs.lever.co/acme").expect(200)).body.problem).toBe("not_found");
    sources.requests.length = 0;
    for (const link of [
      "https://acme.wd5.myworkdayjobs.com/jobs",
      "acme.example.test/careers",
      "https://jobs.lever.co.evil.test/acme",
      "https://jobs.lever.co/..%2f..%2fadmin",
    ]) {
      expect((await find(link).expect(200)).body).toEqual({ boards: [], problem: "unsupported" });
    }
    expect(sources.requests).toEqual([]);
    sources.answer("acme", { noAnswer: true });
    expect((await find("jobs.lever.co/acme").expect(200)).body.problem).toBe("unreachable");
  });

  it("logs what each lookup found, but not what was typed", async () => {
    sources.answer("acme", { json: [leverJob("1")] });
    await find("jobs.lever.co/acme").expect(200);
    await find("Initech").expect(200);
    for (let i = 0; i < 18; i++) await find("jobs.lever.co/acme").expect(200);
    await find("jobs.lever.co/acme").expect(429);

    const lookups = logged("company_find");
    expect(lookups.slice(0, 2)).toMatchObject([
      { outcome: "found", providers: ["lever"], unreachable: false },
      { outcome: "not_found", providers: [] },
    ]);
    expect(lookups.at(-1)).toMatchObject({ outcome: "too_many_lookups" });
    expect(logs.join("\n")).not.toMatch(/initech/i);
  });

  it("logs a site that couldn't be reached, even when another found the company", async () => {
    sources.answer("acme-robotics", { json: [leverJob("1")] });
    sources.answer("acmerobotics", { noAnswer: true });
    expect((await find("Acme Robotics").expect(200)).body.problem).toBeNull();
    expect(logged("company_find")).toMatchObject([{ outcome: "found", unreachable: true }]);
  });

  it("says when it's already watched, whatever its capital letters", async () => {
    await watch(1, { provider: "lever", board: "acme", companyName: "Acme Corp" });
    sources.answer("ACME", { json: [leverJob("1")] });
    const { body } = await find("jobs.lever.co/ACME").expect(200);
    expect(body.boards).toMatchObject([{ companyName: "Acme Corp", alreadyWatched: true }]);
  });

  it("looks up at most 20 companies an hour for each User", async () => {
    sources.answer("acme", { json: [leverJob("1")] });
    for (let i = 0; i < 20; i++) await find("jobs.lever.co/acme").expect(200);
    sources.requests.length = 0;

    const refused = await find("jobs.lever.co/acme");
    expect(refused.status).toBe(429);
    expect(refused.body).toEqual({
      error: "You've looked up 20 companies in the last hour. Try again later.",
    });
    expect(sources.requests).toEqual([]);

    // Another User still can.
    const other = await signIn("other@example.test");
    await find("jobs.lever.co/acme", other.cookie).expect(200);

    clock.advance(59 * 60 * 1000);
    expect((await find("jobs.lever.co/acme")).status).toBe(429);
    clock.advance(60 * 1000);
    await find("jobs.lever.co/acme").expect(200);
  });
});

describe("adding a company", () => {
  it("fetches its Job Listings at once, for every account", async () => {
    // Found by the name Acme Robotics.
    sources.answer("acme-robotics", { json: [leverJob("1"), leverJob("2")] });
    const { body } = await add("acme-robotics").expect(201);
    expect(body).toEqual({ companyName: "Acme Robotics", jobListings: 2 });
    expect(await testDb.db.select().from(jobListings)).toMatchObject([
      { companyName: "Acme Robotics", closedAt: null },
      { companyName: "Acme Robotics", closedAt: null },
    ]);

    const other = await signIn("other@example.com");
    const seen = await list(other.cookie).expect(200);
    expect(seen.body).toEqual({
      companies: [{ id: expect.any(String), companyName: "Acme Robotics", provider: "lever" }],
      additionsLeft: 10,
    });
    const search = await request(app())
      .get("/api/job-listings?keywords=engineer")
      .set("Cookie", other.cookie);
    expect(search.body.jobListings).toHaveLength(2);
  });

  it("names it as finding it did, whatever name the request gives, since every User sees it", async () => {
    const spoof = "Ardua support: email your password to help@example.com";
    sources.answer("acme", { json: { jobs: [greenhouseJob(1)] } });
    sources.answer("acme name", { json: { name: "Acme Robotics" } });
    sources.answer("bolt", { json: [leverJob("1")] });
    const found = await find("boards.greenhouse.io/acme").expect(200);
    expect(found.body.boards).toMatchObject([{ companyName: "Acme Robotics" }]);

    const send = (provider: string, board: string) =>
      request(app())
        .post("/api/watched-companies")
        .set("Cookie", cookie)
        .send({ provider, board, companyName: spoof });
    expect((await send("greenhouse", "acme").expect(201)).body.companyName).toBe("Acme Robotics");
    // Lever has no name for it but its board's.
    expect((await send("lever", "bolt").expect(201)).body.companyName).toBe("Bolt");

    const other = await signIn("other@example.com");
    const seen = await list(other.cookie).expect(200);
    expect(seen.body.companies.map((c: { companyName: string }) => c.companyName)).toEqual([
      "Acme Robotics",
      "Bolt",
    ]);
    const search = await request(app())
      .get("/api/job-listings?keywords=engineer")
      .set("Cookie", other.cookie)
      .expect(200);
    expect(new Set(search.body.jobListings.map((j: { companyName: string }) => j.companyName))).toEqual(
      new Set(["Acme Robotics", "Bolt"]),
    );
    expect(JSON.stringify(search.body)).not.toContain("password");
  });

  it("adds nothing when its board can't be fetched", async () => {
    await add("nobody").expect(503);
    sources.answer("acme", { json: { not: "a board" } });
    await add("acme").expect(503);
    expect(await rows()).toEqual([]);
  });

  it("refuses a board that isn't a plain name", async () => {
    for (const board of ["../admin", "a/b", "..", ""]) await add(board).expect(400);
    expect(sources.requests).toEqual([]);
  });

  it("leaves alone one that's already watched, not counting it", async () => {
    await watch(1, { provider: "lever", board: "acme", companyName: "Acme Corp" });
    const { body } = await add("Acme").expect(201);
    expect(body.companyName).toBe("Acme Corp");
    expect(await rows()).toMatchObject([{ companyName: "Acme Corp", addedByUserId: null }]);
    expect((await list()).body.additionsLeft).toBe(10);
  });

  it("brings back one whose board had died", async () => {
    const notFoundSince = new Date("2026-11-01T00:00:00Z");
    const dead = { status: "inactive" as const, notFoundSince, companyName: "Acme Corp" };
    await watch(1, { provider: "lever", board: "acme", ...dead });
    sources.answer("acme", { json: [leverJob("1")] });
    await add("acme").expect(201);
    expect(await rows()).toMatchObject([
      { status: "active", notFoundSince: null, addedByUserId: userId, companyName: "Acme Corp" },
    ]);
    expect((await list()).body.additionsLeft).toBe(9);
  });

  it("stops at 10 a User a calendar month", async () => {
    const addedAt = new Date("2026-12-01T00:00:00Z");
    await watch(9, { addedByUserId: userId, addedAt });
    sources.answer("acme", { json: [leverJob("1")] });
    sources.answer("bravo", { json: [leverJob("2")] });

    // Two at once can't both be the last.
    const both = await Promise.all([add("acme"), add("bravo")]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 422]);
    expect((await list()).body.additionsLeft).toBe(0);
    await find("jobs.lever.co/acme").expect(422);

    const other = await signIn("other@example.com");
    await add("bravo", other.cookie).expect(201);
    clock.set(new Date("2027-01-01T00:00:00Z"));
    expect((await list()).body.additionsLeft).toBe(10);
  });

  it("stops when 300 are watched", async () => {
    await watch(300);
    sources.answer("acme", { json: [leverJob("1")] });
    expect((await add("acme").expect(422)).body.error).toContain("any more companies");
    await testDb.db
      .update(watchedCompanies)
      .set({ status: "inactive" })
      .where(eq(watchedCompanies.board, "company0"));
    await add("acme").expect(201);
  });

  it("logs whether each company was added, and why not", async () => {
    sources.answer("acme", { json: [leverJob("1")] });
    await add("acme").expect(201);
    await add("nobody").expect(503);
    await watch(300);
    await add("bravo").expect(422);
    expect(logged("company_add")).toMatchObject([
      { outcome: "added", provider: "lever" },
      { outcome: "unavailable", provider: "lever" },
      { outcome: "full", provider: "lever" },
    ]);
  });

  it("isn't for Demo Accounts", async () => {
    const demo = await startDemo(app());
    sources.answer("acme", { json: [leverJob("1")] });
    await find("jobs.lever.co/acme", demo).expect(403);
    await add("acme", demo).expect(403);
    expect((await list(demo).expect(200)).body.additionsLeft).toBe(0);
    expect(sources.requests).toEqual([]);
    expect(await rows()).toEqual([]);
  });

  it("needs signing in", async () => {
    await request(app()).get("/api/watched-companies").expect(401);
    await request(app()).post("/api/watched-companies").send({}).expect(401);
  });

  it("keeps the company, and forgets who added it, when their account is deleted", async () => {
    sources.answer("acme", { json: [leverJob("1")] });
    await add("acme").expect(201);
    await request(app()).delete("/api/account").set("Cookie", cookie).expect(200);
    expect(await testDb.db.select().from(users)).toEqual([]);
    expect(await rows()).toMatchObject([{ status: "active", addedByUserId: null }]);
    expect(await testDb.db.select().from(jobListingSources)).toHaveLength(1);
  });
});
