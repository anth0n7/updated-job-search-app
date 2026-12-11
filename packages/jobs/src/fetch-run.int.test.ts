import { readFileSync } from "node:fs";
import { createLogger } from "@ardua/core";
import {
  fetchRuns,
  fetchRunSources,
  jobListings,
  jobListingSources,
  matches,
  watchedCompanies,
} from "@ardua/core/schema";
import {
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  createUserWithSession,
  greenhouseJob,
  leverJob,
  type FakeClock,
  type FakeJobSources,
  type TestDatabase,
} from "@ardua/core/testing";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runFetchJob } from "./fetch-run.ts";

const recorded = JSON.parse(
  readFileSync(new URL("./fixtures/greenhouse-board.json", import.meta.url), "utf8"),
) as unknown;
const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
const RUN_EVERY_MS = 6 * HOUR_MS;

let testDb: TestDatabase;
let clock: FakeClock;
let sources: FakeJobSources;
let waits: number[];

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
beforeEach(async () => {
  for (const table of [jobListings, watchedCompanies, fetchRuns]) await testDb.db.delete(table);
  clock = createFakeClock(new Date("2026-12-01T12:17:00Z"));
  sources = createFakeJobSources();
  waits = [];
});

// Adds a Watched Company whose board lists these jobs.
async function watch(board: string, jobs?: unknown[]) {
  await testDb.db.insert(watchedCompanies).values({
    provider: "greenhouse",
    board,
    companyName: `${board} Inc`,
    companyDomain: `${board}.example`,
  });
  if (jobs) lists(board, jobs);
}

const lists = (board: string, jobs: unknown[], etag?: string) =>
  sources.answer(board, { json: { jobs }, etag });

// One fetch run; the next is six hours later.
async function run() {
  const result = await runFetchJob({
    db: testDb.db,
    clock,
    fetcher: sources.fetcher,
    wait: async (ms) => {
      waits.push(ms);
      clock.advance(ms);
    },
    logger: createLogger(() => {}),
  });
  clock.advance(RUN_EVERY_MS);
  return result;
}

const listings = () => testDb.db.select().from(jobListings).orderBy(asc(jobListings.title));
async function openTitles() {
  return (await listings()).filter((l) => l.closedAt === null).map((l) => l.title);
}

// The last run's record of one board.
async function recordOf(board: string) {
  const runs = await testDb.db.select().from(fetchRuns).orderBy(asc(fetchRuns.startedAt));
  const records = await testDb.db
    .select()
    .from(fetchRunSources)
    .where(eq(fetchRunSources.fetchRunId, runs.at(-1)!.id));
  return records.find((r) => r.board === board);
}

async function company(board: string) {
  const [row] = await testDb.db.select().from(watchedCompanies).where(eq(watchedCompanies.board, board));
  return row!;
}

describe("fetching a Greenhouse board", () => {
  it("saves a recorded board's US Job Listings with their basics", async () => {
    await watch("duolingo");
    sources.answer("duolingo", { json: recorded });

    expect(await run()).toEqual({ failure: null });

    const saved = await listings();
    // The fourth, in India, isn't kept.
    expect(saved.map((l) => l.title)).toEqual([
      "Ad Sales Lead, Programmatic",
      "AI Research Engineer, New PhD Graduate",
      "Motion Designer Thrive Intern",
    ]);
    expect(saved[0]).toMatchObject({
      kind: "fetched",
      companyName: "duolingo Inc",
      companyDomain: "duolingo.example",
      locationText: "New York, NY",
      places: [{ city: "New York", state: "NY", country: "US" }],
      workMode: null,
      postedAt: new Date("2026-09-28T13:09:53Z"),
      closedAt: null,
      wordingChangedAt: null,
    });
    expect(saved[1]!.salaryText).toBe("$137,700—$186,300 USD");
    expect(saved[2]!.salaryText).toBe("$34—$36 USD");
    // HTML escaped as HTML, as readable text.
    expect(saved[1]!.description).toContain("At Duolingo, you’ll join a team");
    expect(saved[1]!.description).toContain("\n• Solve our most ambitious problems");
    expect(saved[1]!.description).not.toMatch(/[<>]|&\w+;/);

    const found = await testDb.db.select().from(jobListingSources);
    expect(found).toHaveLength(3);
    expect(found.find((s) => s.externalId === "8851677002")).toMatchObject({
      jobListingId: saved[0]!.id,
      provider: "greenhouse",
      board: "duolingo",
      url: "https://careers.duolingo.com/jobs/8851677002?gh_jid=8851677002",
    });
    expect(await recordOf("duolingo")).toMatchObject({
      outcome: "fetched",
      found: 3,
      new: 3,
      changed: 0,
      closed: 0,
      error: null,
    });
  });

  it("keeps US and remote Job Listings, and ones that don't say where they are", async () => {
    await watch("acme", [
      greenhouseJob(1, { title: "US", location: { name: "Austin, TX; London" } }),
      greenhouseJob(2, { title: "London", location: { name: "London" } }),
      greenhouseJob(3, { title: "Remote", location: { name: "Remote" } }),
      greenhouseJob(4, { title: "Remote Canada", location: { name: "Remote - Canada" } }),
      greenhouseJob(5, { title: "Nowhere", location: { name: "Flexible" } }),
      greenhouseJob(6, {
        title: "Office abroad",
        location: { name: "Hybrid" },
        offices: [{ name: "EMEA HQ", location: "Dublin, Ireland" }],
      }),
    ]);

    await run();

    const saved = await listings();
    expect(saved.map((l) => l.title)).toEqual(["Nowhere", "Remote", "US"]);
    expect(saved.map((l) => l.places)).toEqual([
      [],
      [],
      [
        { city: "Austin", state: "TX", country: "US" },
        { city: "London", country: "GB" },
      ],
    ]);
  });

  it.each([
    ["The range is $96,800 - $108,900 USD annually for the US.", "$96,800 - $108,900 USD annually"],
    ["Pay: $120k–$150k.", "$120k–$150k"],
    ["We pay $62/hour. ", "$62/hour"],
    ["Between $30 and $40 per hour, plus tips", "$30 and $40 per hour"],
    ["We grew from $1 billion to $2 billion in 2025.", null],
    ["We raised $50 - $60 million.", null],
    ["A $500 stipend", null],
  ])("reads the salary in %j as %j", async (words, salaryText) => {
    await watch("acme", [greenhouseJob(1, { content: `&lt;p&gt;${words}&lt;/p&gt;` })]);

    await run();

    expect((await listings())[0]!.salaryText).toBe(salaryText);
  });

  it("doesn't fetch an inactive Watched Company", async () => {
    await watch("gone", [greenhouseJob(1)]);
    await testDb.db.update(watchedCompanies).set({ status: "inactive" });

    expect(await run()).toEqual({ failure: null });

    expect(sources.requests).toEqual([]);
  });
});

describe("a board that hasn't changed", () => {
  it("is asked with its ETag, and answering not modified leaves its Job Listings open", async () => {
    await watch("acme");
    lists("acme", [greenhouseJob(1)], '"v1"');

    await run();
    await run();
    await run();

    expect(sources.requests.map((r) => r.headers["if-none-match"])).toEqual([undefined, '"v1"', '"v1"']);
    expect(await openTitles()).toEqual(["Engineer 1"]);
    expect(await recordOf("acme")).toMatchObject({ outcome: "not_modified", found: 1, new: 0, closed: 0 });
    expect((await company("acme")).lastFetchedAt).toEqual(new Date("2026-12-02T00:17:00Z"));
  });

  it("still counts as a fetch a Job Listing is missing from", async () => {
    await watch("acme", [greenhouseJob(1), greenhouseJob(2)]);
    await run();
    lists("acme", [greenhouseJob(1)], '"v2"');
    await run();
    expect(await openTitles()).toEqual(["Engineer 1", "Engineer 2"]);

    await run();

    expect(await openTitles()).toEqual(["Engineer 1"]);
    expect(await recordOf("acme")).toMatchObject({ outcome: "not_modified", closed: 1 });
  });
});

describe("closing", () => {
  it("closes a Job Listing missing from two successful fetches in a row, and reopens the same one", async () => {
    await watch("acme", [greenhouseJob(1), greenhouseJob(2)]);
    await run();
    const id = (await listings()).find((l) => l.title === "Engineer 2")!.id;
    const { userId } = await createUserWithSession(testDb.db, clock);
    await testDb.db.insert(matches).values({
      userId,
      jobListingId: id,
      label: "good",
      isTargetRole: true,
      missedMustHaves: 0,
      hasConflict: false,
      checklistVersion: 1,
      checklist: {} as never,
      scoredAt: clock.now(),
    });

    lists("acme", [greenhouseJob(1)]);
    await run();
    expect(await openTitles()).toEqual(["Engineer 1", "Engineer 2"]);
    await run();
    expect(await openTitles()).toEqual(["Engineer 1"]);
    expect(await recordOf("acme")).toMatchObject({ found: 1, closed: 1 });

    lists("acme", [greenhouseJob(1), greenhouseJob(2)]);
    await run();
    expect(await openTitles()).toEqual(["Engineer 1", "Engineer 2"]);
    expect((await listings()).find((l) => l.title === "Engineer 2")!.id).toBe(id);
    expect(await testDb.db.select().from(matches).where(eq(matches.jobListingId, id))).toHaveLength(1);
    expect(await recordOf("acme")).toMatchObject({ found: 2, new: 0 });
  });

  it("doesn't count two misses that aren't in a row", async () => {
    await watch("acme");
    for (const jobs of [[1, 2], [1], [1, 2], [1]]) {
      lists(
        "acme",
        jobs.map((id) => greenhouseJob(id)),
      );
      await run();
    }

    expect(await openTitles()).toEqual(["Engineer 1", "Engineer 2"]);
  });

  it("doesn't count a failed fetch as a miss", async () => {
    await watch("acme", [greenhouseJob(1), greenhouseJob(2)]);
    await run();
    lists("acme", [greenhouseJob(1)]);
    await run();
    sources.answer("acme", { status: 500 });
    await run();

    expect(await openTitles()).toEqual(["Engineer 1", "Engineer 2"]);
  });

  it("closes one that moves out of the US", async () => {
    await watch("acme", [greenhouseJob(1)]);
    await run();
    lists("acme", [greenhouseJob(1, { location: { name: "Berlin, Germany" } }), greenhouseJob(2)]);
    await run();
    await run();

    expect(await openTitles()).toEqual(["Engineer 2"]);
  });

  const ten = Array.from({ length: 10 }, (_, i) => greenhouseJob(i));

  it.each([
    ["listing nothing each time", undefined],
    ["saying not modified", '"empty"'],
  ])("waits 3 days when a board of 10 lists none, %s", async (_, etag) => {
    await watch("acme", ten);
    await run();
    lists("acme", [], etag);

    // The first empty fetch is at 6 hours, so 3 days of them is 13 fetches.
    for (let i = 0; i < 12; i++) await run();
    expect(await openTitles()).toHaveLength(10);

    await run();
    expect(await openTitles()).toEqual([]);
    expect(await recordOf("acme")).toMatchObject({ closed: 10 });
  });

  it("forgets an empty spell once the board lists something", async () => {
    await watch("acme", ten);
    await run();
    lists("acme", []);
    for (let i = 0; i < 10; i++) await run();
    lists("acme", ten);
    await run();
    lists("acme", []);
    for (let i = 0; i < 10; i++) await run();

    expect(await openTitles()).toHaveLength(10);
  });

  it("closes a smaller board that lists none as usual", async () => {
    await watch("acme", ten.slice(0, 9));
    await run();
    lists("acme", []);
    await run();
    await run();

    expect(await openTitles()).toEqual([]);
  });
});

describe("edits", () => {
  it.each([
    ["title", { title: "Lead Engineer" }],
    ["location", { location: { name: "Dallas, TX" } }],
    ["description", { content: "&lt;p&gt;Build other things.&lt;/p&gt;" }],
  ])("saves a changed %s and marks the wording changed", async (_, change) => {
    await watch("acme", [greenhouseJob(1)]);
    await run();
    const [before] = await listings();
    const changedAt = clock.now();
    lists("acme", [greenhouseJob(1, change)]);
    await run();

    const [after] = await listings();
    expect(after!.id).toBe(before!.id);
    expect(after).not.toEqual(before);
    expect(after!.wordingChangedAt).toEqual(changedAt);
    expect(await recordOf("acme")).toMatchObject({ new: 0, changed: 1 });
  });

  it("saves any other change without marking the wording changed", async () => {
    // Lever says a job's pay and work mode apart from its wording.
    await testDb.db
      .insert(watchedCompanies)
      .values({ provider: "lever", board: "acme", companyName: "acme Inc", companyDomain: "acme.example" });
    sources.answer("acme", { json: [leverJob("1")] });
    await run();
    expect(await listings()).toMatchObject([{ workMode: null, salaryText: null }]);
    sources.answer("acme", {
      json: [
        leverJob("1", {
          hostedUrl: "https://example.com/new",
          workplaceType: "hybrid",
          salaryRange: { min: 90_000, max: 120_000, currency: "USD", interval: "per-year-salary" },
        }),
      ],
    });
    await run();

    expect(await listings()).toMatchObject([
      { workMode: "hybrid", salaryText: "$90,000 - $120,000 per year", wordingChangedAt: null },
    ]);
    const [source] = await testDb.db.select().from(jobListingSources);
    expect(source!.url).toBe("https://example.com/new");
    expect(await recordOf("acme")).toMatchObject({ changed: 1 });
  });

  it("counts nothing changed when the board only re-dates its jobs", async () => {
    await watch("acme", [greenhouseJob(1)]);
    await run();
    lists("acme", [greenhouseJob(1, { updated_at: "2026-12-01T00:00:00Z" })]);
    await run();

    expect(await recordOf("acme")).toMatchObject({ changed: 0 });
  });
});

describe("a board that fails", () => {
  // Enough working boards that one failure doesn't fail the run.
  async function watchWorkingBoards() {
    for (const board of ["b1", "b2", "b3"]) await watch(board, [greenhouseJob(1)]);
  }

  it.each([
    ["JSON that isn't a board", { json: { postings: [] } }],
    [
      "one bad job among good ones",
      { json: { jobs: [greenhouseJob(7), { ...greenhouseJob(8), title: null }] } },
    ],
    [
      "a link that isn't a web page",
      { json: { jobs: [greenhouseJob(7, { absolute_url: "javascript:alert(1)" })] } },
    ],
    ["text that isn't JSON", { status: 200, body: "<html>" }],
  ])("saves none of it when it sends %s", async (_, reply) => {
    await watchWorkingBoards();
    await watch("acme", [greenhouseJob(1, { title: "Kept" })]);
    await run();
    sources.answer("acme", reply);

    expect(await run()).toEqual({ failure: null });

    expect(await openTitles()).toContain("Kept");
    expect(await openTitles()).not.toContain("Engineer 7");
    expect(await recordOf("acme")).toMatchObject({ outcome: "failed", found: 0 });
    expect((await recordOf("acme"))!.error).toBeTruthy();
    expect(await recordOf("b1")).toMatchObject({ outcome: "fetched" });
    expect(waits).toEqual([]);
  });

  it("tries a server error or no answer twice more, waiting longer each time", async () => {
    await watch("acme");
    sources.answer("acme", { status: 500 }, { noAnswer: true }, { json: { jobs: [greenhouseJob(1)] } });

    expect(await run()).toEqual({ failure: null });

    expect(sources.requests).toHaveLength(3);
    expect(waits).toHaveLength(2);
    expect(waits[1]!).toBeGreaterThan(waits[0]!);
    expect(await openTitles()).toEqual(["Engineer 1"]);
  });

  it("gives up after two retries", async () => {
    await watchWorkingBoards();
    await watch("acme");
    sources.answer("acme", { status: 502 });

    expect(await run()).toEqual({ failure: null });

    expect(sources.requests.filter((r) => r.board === "acme")).toHaveLength(3);
    expect(await recordOf("acme")).toMatchObject({ outcome: "failed", error: "HTTP 502" });
  });

  it("records since when a board isn't found, without retrying", async () => {
    await watchWorkingBoards();
    await watch("acme");
    const firstMissed = clock.now();
    await run();
    await run();

    expect(sources.requests.filter((r) => r.board === "acme")).toHaveLength(2);
    expect((await company("acme")).notFoundSince).toEqual(firstMissed);
    expect((await company("acme")).lastFetchedAt).toBeNull();

    lists("acme", []);
    await run();
    expect((await company("acme")).notFoundSince).toBeNull();
  });

  it("waits as long as it's told to try later", async () => {
    await watch("acme");
    sources.answer(
      "acme",
      { status: 429, headers: { "retry-after": "30" } },
      { json: { jobs: [greenhouseJob(1)] } },
    );

    await run();

    expect(waits).toEqual([30_000]);
    expect(await openTitles()).toEqual(["Engineer 1"]);
  });

  it("understands a date to try later at", async () => {
    await watch("acme");
    const at = new Date(clock.now().getTime() + 20_000).toUTCString();
    sources.answer("acme", { status: 503, headers: { "retry-after": at } }, { json: { jobs: [] } });

    await run();

    expect(waits).toEqual([20_000]);
  });

  it("told to try much later, leaves the provider's other boards for the next run", async () => {
    await watch("a1");
    sources.answer("a1", { status: 429, headers: { "retry-after": "3600" } });
    for (const board of ["b1", "b2", "b3"]) await watch(board, [greenhouseJob(1)]);

    const { failure } = await run();

    expect(sources.requests.length).toBeLessThanOrEqual(2);
    expect(waits).toEqual([]);
    expect(failure).not.toBeNull();
  });
});

describe("the whole run", () => {
  it("fails when over a quarter of boards fail, and not at a quarter", async () => {
    for (const board of ["b1", "b2", "b3"]) await watch(board, [greenhouseJob(1)]);
    await watch("bad1");
    expect(await run()).toEqual({ failure: null });

    await watch("bad2");
    expect((await run()).failure).toBe("2 of 5 boards failed");
    const runs = await testDb.db.select().from(fetchRuns).orderBy(asc(fetchRuns.startedAt));
    expect(runs.map((r) => r.failure)).toEqual([null, "2 of 5 boards failed"]);
    // The others were saved all the same.
    expect(await openTitles()).toHaveLength(3);
  });

  it("fails just over a quarter: 2 of 7 boards", async () => {
    for (const board of ["b1", "b2", "b3", "b4", "b5"]) await watch(board, [greenhouseJob(1)]);
    await watch("bad1");
    await watch("bad2");
    expect((await run()).failure).toBe("2 of 7 boards failed");
  });

  it("fails when a whole provider fails", async () => {
    await watch("bad1");

    expect((await run()).failure).toMatch(/every greenhouse board failed/i);
  });

  it("fails when the database can't be reached", async () => {
    const gone = await createTestDatabase();
    await gone.destroy();

    await expect(
      runFetchJob({
        db: gone.db,
        clock,
        fetcher: sources.fetcher,
        wait: async () => {},
        logger: createLogger(() => {}),
      }),
    ).rejects.toThrow();
  });

  it("makes at most two requests to a provider at a time", async () => {
    for (let i = 0; i < 6; i++) await watch(`b${i}`, [greenhouseJob(1)]);

    await run();

    expect(sources.requests).toHaveLength(6);
    expect(sources.mostAtOnce).toBe(2);
  });

  it("keeps its records 30 days", async () => {
    await watch("acme", [greenhouseJob(1)]);
    const first = clock.now();
    await run();
    clock.set(new Date(first.getTime() + 29 * DAY_MS));
    await run();
    expect(await testDb.db.select().from(fetchRuns)).toHaveLength(2);

    clock.set(new Date(first.getTime() + 30 * DAY_MS + HOUR_MS));
    await run();

    expect(await testDb.db.select().from(fetchRuns)).toHaveLength(2);
    expect(await testDb.db.select().from(fetchRunSources)).toHaveLength(2);
  });
});
