import { createLogger } from "@ardua/core";
import {
  fetchRuns,
  fetchRunSources,
  jobListings,
  jobListingSources,
  savedSearches,
  usaJobsQueries,
  users,
  watchedCompanies,
} from "@ardua/core/schema";
import {
  createFakeClock,
  createFakeJobSources,
  createFakeUsaJobs,
  createTestDatabase,
  createUserWithSession,
  greenhouseJob,
  usaJob,
  usaJobsResults,
  type FakeClock,
  type FakeUsaJobs,
  type TestDatabase,
} from "@ardua/core/testing";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runFetchJob } from "./fetch-run.ts";

const HOUR_MS = 60 * 60 * 1000;
const ACCESS = { apiKey: "test-key", email: "owner@example.com" };

let testDb: TestDatabase;
let clock: FakeClock;
let usaJobs: FakeUsaJobs;
let userId: string;

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
beforeEach(async () => {
  for (const table of [jobListings, watchedCompanies, fetchRuns, usaJobsQueries, users]) {
    await testDb.db.delete(table);
  }
  clock = createFakeClock(new Date("2026-12-01T12:17:00Z"));
  usaJobs = createFakeUsaJobs();
  ({ userId } = await createUserWithSession(testDb.db, clock));
});

async function search(criteria: Partial<typeof savedSearches.$inferInsert>) {
  const [row] = await testDb.db
    .insert(savedSearches)
    .values({
      userId,
      name: "Search",
      keywords: "",
      places: [],
      workModes: [],
      createdAt: clock.now(),
      ...criteria,
    })
    .returning();
  return row!;
}

// One fetch run; the next is six hours later.
async function run(access: typeof ACCESS | null = ACCESS, fetcher = usaJobs.fetcher) {
  const result = await runFetchJob({
    db: testDb.db,
    clock,
    fetcher,
    wait: async (ms) => clock.advance(ms),
    logger: createLogger(() => {}),
    usaJobs: access,
  });
  clock.advance(6 * HOUR_MS);
  return result;
}

const finds = (...items: unknown[]) => usaJobs.answer(() => usaJobsResults(items));
const titlesAsked = () => usaJobs.requests.map((r) => r.params.PositionTitle);
const listings = () => testDb.db.select().from(jobListings).orderBy(asc(jobListings.title));
async function openTitles() {
  return (await listings()).filter((l) => l.closedAt === null).map((l) => l.title);
}
// The last run's records.
async function records() {
  const runs = await testDb.db.select().from(fetchRuns).orderBy(asc(fetchRuns.startedAt));
  return testDb.db
    .select()
    .from(fetchRunSources)
    .where(eq(fetchRunSources.fetchRunId, runs.at(-1)!.id));
}

describe("asking USAJobs", () => {
  it("asks for a Saved Search's newest 500, with the key", async () => {
    await search({ keywords: "nurse", places: ["columbus, oh", "Ohio"] });

    expect(await run()).toEqual({ failure: null });

    expect(usaJobs.requests).toHaveLength(1);
    expect(usaJobs.requests[0]!.params).toEqual({
      PositionTitle: "nurse",
      LocationName: "columbus, Ohio;Ohio",
      ResultsPerPage: "500",
      Page: "1",
      SortField: "opendate",
      SortDirection: "desc",
      Fields: "Full",
    });
    expect(usaJobs.requests[0]!.headers).toMatchObject({
      "authorization-key": "test-key",
      "user-agent": "owner@example.com",
    });
  });

  it.each([
    ["a query for each phrase", { keywords: "nurse, it specialist" }, ["nurse|", "it specialist|"]],
    ["a place by its name", { places: ["Washington, DC"] }, ["|Washington DC, District of Columbia"]],
    ["a place it can't name, as typed", { places: ["Bay Area; x"] }, ["|Bay Area x"]],
    [
      "remote apart from other places",
      { keywords: "nurse", places: ["Remote", "Ohio"] },
      ["nurse||remote", "nurse|Ohio"],
    ],
    [
      "only remote ones when that's the only work mode",
      { keywords: "nurse", workModes: ["remote"] },
      ["nurse||remote"],
    ],
    ["no place when any is allowed", { keywords: "nurse", places: ["Ohio", "United States"] }, ["nurse|"]],
    ["nothing without a title or a place", { workModes: ["hybrid"], postedWithinDays: 7 }, []],
    ["nothing for anywhere at all", { places: ["USA"] }, []],
    ["nothing for only punctuation", { keywords: "?!", places: ["Ohio"] }, []],
  ])("asks %s", async (_, criteria, expected) => {
    await search(criteria);

    await run();

    const asked = usaJobs.requests.map(({ params: p }) =>
      [p.PositionTitle ?? "", p.LocationName ?? "", ...(p.RemoteIndicator === "True" ? ["remote"] : [])].join(
        "|",
      ),
    );
    expect(asked.sort()).toEqual([...expected].sort());
  });

  it("runs identical queries of different Users once", async () => {
    const other = await createUserWithSession(testDb.db, clock);
    await search({ keywords: "Nurse", places: ["Ohio", "Remote"] });
    await search({ keywords: "nurse ", places: ["remote", "OH"], userId: other.userId, postedWithinDays: 3 });

    await run();

    expect(usaJobs.requests).toHaveLength(2);
  });

  it("never sends a Demo Account's Saved Searches", async () => {
    const demo = await createUserWithSession(testDb.db, clock);
    await testDb.db.update(users).set({ kind: "demo" }).where(eq(users.id, demo.userId));
    await search({ keywords: "demo nurse", userId: demo.userId });

    await run();
    expect(usaJobs.requests).toEqual([]);
    expect(await records()).toEqual([]);

    await search({ keywords: "nurse" });
    await run();
    expect(titlesAsked()).toEqual(["nurse"]);
  });

  it("asks at most 20 a run, longest-waiting first", async () => {
    for (let i = 10; i < 35; i++) {
      await search({ keywords: `t${i}` });
      clock.advance(1000);
    }
    const all = Array.from({ length: 25 }, (_, i) => `t${i + 10}`);

    await run();
    expect(titlesAsked()).toEqual(all.slice(0, 20));

    // New, but the five passed over have waited longer, and those asked less long than both.
    await search({ keywords: "new", createdAt: new Date(clock.now().getTime() - HOUR_MS) });
    usaJobs.requests.length = 0;
    await run();
    expect(titlesAsked()).toEqual([...all.slice(20), ...all.slice(0, 15)]);

    usaJobs.requests.length = 0;
    await run();
    expect(titlesAsked().slice(0, 6)).toEqual([...all.slice(15, 20), "new"]);
  });

  it("forgets a query once its Saved Search is deleted", async () => {
    const { id } = await search({ keywords: "nurse" });
    await run();
    await testDb.db.delete(savedSearches).where(eq(savedSearches.id, id));
    await run();

    expect(await testDb.db.select().from(usaJobsQueries)).toEqual([]);
    expect(usaJobs.requests).toHaveLength(1);
  });

  it("is left out without a key", async () => {
    await search({ keywords: "nurse" });

    expect(await run(null)).toEqual({ failure: null });

    expect(usaJobs.requests).toEqual([]);
    expect(await records()).toEqual([]);
  });
});

describe("what USAJobs finds", () => {
  it("becomes Job Listings", async () => {
    await search({ keywords: "it" });
    finds(usaJob(1));

    await run();

    const [saved] = await listings();
    expect(saved).toMatchObject({
      kind: "fetched",
      title: "IT Specialist 1",
      companyName: "Space and Naval Warfare Systems Command",
      locationText: "Point Loma Complex, San Diego, California",
      places: [{ city: "San Diego", state: "CA", country: "US" }],
      workMode: null,
      salaryText: "$92,108 - $119,746 per year",
      postedAt: new Date("2026-11-25T00:00:00Z"),
    });
    expect(saved!.description).toBe(
      [
        "Summary\nJoin the team.",
        "Duties\nRun the network.\nFix the servers.",
        "Qualifications\nOne year of specialized experience.",
        "Education\nA degree, or experience.",
      ].join("\n\n"),
    );
    const [source] = await testDb.db.select().from(jobListingSources);
    expect(source).toMatchObject({
      provider: "usajobs",
      externalId: "1",
      url: "https://www.usajobs.gov/GetJob/ViewDetails/1",
    });
  });

  const at = (LocationName: string, CountryCode = "United States", state?: string) => ({
    LocationName,
    CountryCode,
    CountrySubDivisionCode: state,
    CityName: LocationName,
  });

  it("keeps US and remote ones, with every place", async () => {
    await search({ keywords: "it" });
    finds(
      usaJob(1, { PositionLocation: [at("Ramstein, Germany", "Germany")] }),
      usaJob(2, { PositionLocation: [at("Anywhere in the U.S. (remote job)")] }),
      usaJob(3, {
        PositionLocationDisplay: "Multiple Locations",
        PositionLocation: [at("Tokyo, Japan", "Japan"), at("Dayton, Ohio", undefined, "Ohio")],
      }),
    );

    await run();

    const saved = await listings();
    expect(saved.map((l) => [l.title, l.locationText, l.workMode, l.places])).toEqual([
      ["IT Specialist 2", "Anywhere in the U.S. (remote job)", "remote", [{ country: "US" }]],
      [
        "IT Specialist 3",
        "Dayton, Ohio; Tokyo, Japan",
        null,
        [{ country: "JP" }, { city: "Dayton", state: "OH", country: "US" }],
      ],
    ]);
  });

  it("is saved and counted once, in one record, however many queries find it", async () => {
    await search({ keywords: "nurse" });
    await search({ keywords: "welder" });
    usaJobs.answer((p) =>
      usaJobsResults(p.PositionTitle === "nurse" ? [usaJob(1), usaJob(2)] : [usaJob(2), usaJob(3)]),
    );

    await run();
    expect(await records()).toMatchObject([
      { provider: "usajobs", outcome: "fetched", found: 3, new: 3, changed: 0, closed: 0, error: null },
    ]);
    expect(await openTitles()).toHaveLength(3);

    finds(usaJob(1, { PositionTitle: "Nurse" }));
    await run();
    expect(await records()).toMatchObject([{ found: 1, new: 0, changed: 1, closed: 0 }]);
  });

  it("doesn't stop Watched Companies being fetched", async () => {
    await search({ keywords: "it" });
    finds(usaJob(1));
    await testDb.db
      .insert(watchedCompanies)
      .values({ provider: "greenhouse", board: "acme", companyName: "Acme" });
    const boards = createFakeJobSources();
    boards.answer("acme", { json: { jobs: [greenhouseJob(1)] } });

    await run(ACCESS, (url, init) =>
      url.startsWith("https://data.usajobs.gov/") ? usaJobs.fetcher(url, init) : boards.fetcher(url, init),
    );

    expect(await openTitles()).toEqual(["Engineer 1", "IT Specialist 1"]);
    expect((await records()).map((r) => r.provider).sort()).toEqual(["greenhouse", "usajobs"]);
  });
});

describe("closing", () => {
  it("closes a Job Listing after its closing date, not for being missing", async () => {
    await search({ keywords: "it" });
    finds(usaJob(1));
    await run();
    const id = (await listings())[0]!.id;
    finds();
    for (let i = 0; i < 3; i++) await run();
    expect(await openTitles()).toEqual(["IT Specialist 1"]);

    // Applications are taken all of December 10, in Washington, DC.
    clock.set(new Date("2026-12-11T04:59:00Z"));
    await run();
    expect(await openTitles()).toEqual(["IT Specialist 1"]);
    expect(await records()).toMatchObject([{ closed: 0 }]);

    clock.set(new Date("2026-12-11T05:00:00Z"));
    await run();
    expect(await openTitles()).toEqual([]);
    expect(await records()).toMatchObject([{ closed: 1 }]);

    finds(usaJob(1, { ApplicationCloseDate: "2026-12-20T23:59:59.9970" }));
    await run();
    expect(await openTitles()).toEqual(["IT Specialist 1"]);
    expect((await listings())[0]!.id).toBe(id);
  });

  it("goes by a closing date that changed", async () => {
    await search({ keywords: "it" });
    finds(usaJob(1), usaJob(2));
    await run();
    finds(
      usaJob(1, { ApplicationCloseDate: "2026-11-30T00:00:00Z" }),
      usaJob(2, { ApplicationCloseDate: "2026-12-30T00:00:00Z" }),
      usaJob(3, { ApplicationCloseDate: "2026-11-30T00:00:00Z" }),
    );
    await run();
    expect(await openTitles()).toEqual(["IT Specialist 2"]);

    finds();
    clock.set(new Date("2026-12-20T00:00:00Z"));
    await run();
    expect(await openTitles()).toEqual(["IT Specialist 2"]);
  });

  it.each([
    ["there's no key", null],
    ["USAJobs fails", ACCESS],
  ])("closes even when %s", async (_, access) => {
    await search({ keywords: "it" });
    finds(usaJob(1));
    await run();

    usaJobs.answer(() => new Response("", { status: 500 }));
    clock.set(new Date("2026-12-12T00:00:00Z"));
    await run(access);

    expect(await openTitles()).toEqual([]);
  });
});

describe("a query that fails", () => {
  beforeEach(async () => {
    await search({ keywords: "a" });
    clock.advance(1000);
    await search({ keywords: "b" });
  });

  it("doesn't stop the others when its data is wrong", async () => {
    usaJobs.answer((p) =>
      p.PositionTitle === "a"
        ? usaJobsResults([usaJob(1), { MatchedObjectId: "2" }])
        : usaJobsResults([usaJob(3)]),
    );

    expect(await run()).toEqual({ failure: null });

    expect(await openTitles()).toEqual(["IT Specialist 3"]);
    const [record] = await records();
    expect(record).toMatchObject({ outcome: "fetched", found: 1, new: 1 });
    expect(record!.error).toMatch(/^1 of 2 queries worked: Unexpected/);
  });

  it("leaves the rest for the next run when USAJobs isn't answering, and they go first", async () => {
    usaJobs.answer(() => new Response("", { status: 502 }));

    expect((await run()).failure).toBe("USAJobs failed");

    expect(titlesAsked()).toEqual(["a", "a", "a"]);
    expect(await records()).toMatchObject([{ outcome: "failed", error: "HTTP 502", found: 0 }]);

    usaJobs.requests.length = 0;
    finds();
    await run();
    expect(titlesAsked()).toEqual(["b", "a"]);
  });
});
