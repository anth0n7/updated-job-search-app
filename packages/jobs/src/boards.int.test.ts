import { readFileSync } from "node:fs";
import { addRemoteSources, createLogger } from "@ardua/core";
import {
  fetchRuns,
  fetchRunSources,
  jobListings,
  jobListingSources,
  remoteSources,
  watchedCompanies,
} from "@ardua/core/schema";
import {
  ashbyJob,
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  createUserWithSession,
  greenhouseJob,
  leverJob,
  remotiveJob,
  type FakeClock,
  type FakeJobSources,
  type TestDatabase,
} from "@ardua/core/testing";
import { asc, desc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runFetchJob } from "./fetch-run.ts";

// What's particular to company boards: Lever's and Ashby's formats, jobs listed more than once, dead
// boards, and boards too big to keep whole. fetch-run.int.test.ts has the rest of the fetch run.

const recorded = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), "utf8")) as unknown;
const HOUR_MS = 60 * 60 * 1000;

type Provider = "greenhouse" | "lever" | "ashby";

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
  for (const table of [jobListings, watchedCompanies, remoteSources, fetchRuns])
    await testDb.db.delete(table);
  clock = createFakeClock(new Date("2026-12-01T12:17:00Z"));
  sources = createFakeJobSources();
  waits = [];
});

// What a provider wraps a board's jobs in.
const boardOf = (provider: Provider, jobs: unknown[]) => (provider === "lever" ? jobs : { jobs });

// Watches a company whose board, of the same name, lists these jobs.
async function watch(provider: Provider, board: string, jobs: unknown[], companyName = "Acme") {
  await testDb.db.insert(watchedCompanies).values({ provider, board, companyName });
  lists(provider, board, jobs);
}

const lists = (provider: Provider, board: string, jobs: unknown[]) =>
  sources.answer(board, { json: boardOf(provider, jobs) });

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
  clock.advance(6 * HOUR_MS);
  return result;
}

const listings = () =>
  testDb.db.select().from(jobListings).orderBy(asc(jobListings.title), asc(jobListings.createdAt));
const found = () => testDb.db.select().from(jobListingSources).orderBy(asc(jobListingSources.url));
async function company(board: string) {
  const [row] = await testDb.db.select().from(watchedCompanies).where(eq(watchedCompanies.board, board));
  return row!;
}
// The latest record of one board.
async function recordOf(board: string) {
  const [record] = await testDb.db
    .select({ record: fetchRunSources })
    .from(fetchRunSources)
    .innerJoin(fetchRuns, eq(fetchRuns.id, fetchRunSources.fetchRunId))
    .where(eq(fetchRunSources.board, board))
    .orderBy(desc(fetchRuns.startedAt))
    .limit(1);
  return record!.record;
}

describe("fetching a Lever board", () => {
  it("saves a recorded board's US Job Listings with their basics", async () => {
    await watch("lever", "matchgroup", [], "Match Group");
    sources.answer("matchgroup", { json: recorded("lever-board.json") });

    expect(await run()).toEqual({ failure: null });

    const saved = await listings();
    // The third, in Japan, isn't kept.
    expect(saved.map((l) => l.title)).toEqual(["Android Engineer Intern", "Software Engineer II, Backend"]);
    expect(saved[0]).toMatchObject({
      companyName: "Match Group",
      locationText: "Los Angeles, California",
      places: [{ city: "Los Angeles", state: "CA", country: "US" }],
      workMode: "hybrid",
      salaryText: "$47 per hour",
      postedAt: new Date(1793935695137),
    });
    expect(saved[1]).toMatchObject({
      locationText: "Los Angeles, California; San Francisco, California; Palo Alto, California",
      salaryText: "$145,000 - $150,000 per year",
    });
    expect(saved[1]!.places).toHaveLength(3);
    // The description, then its sections with their bullets, then the pay.
    expect(saved[1]!.description).toMatch(
      /^Our Mission\n[^]+\nIn this role you will:\n+\s*• Design, develop[^]+\nYou'll need:\n[^]+This salary range/,
    );
    expect(saved[1]!.description).not.toMatch(/<\w|&\w+;/);
    const [source] = await found();
    expect(source).toMatchObject({
      provider: "lever",
      board: "matchgroup",
      externalId: "990882fc-4d03-4a49-b16c-4af72b8a2094",
      url: "https://jobs.lever.co/matchgroup/990882fc-4d03-4a49-b16c-4af72b8a2094",
    });
  });

  it.each([
    ["no place in its location", { categories: { location: "Field" }, country: "GB" }, null],
    ["a US country", { categories: { location: "Field" }, country: "US" }, [{ country: "US" }]],
    ["no location at all", { categories: {}, country: null }, []],
  ])("goes by the country given with %s", async (_, job, places) => {
    await watch("lever", "acme", [leverJob("a", job)]);
    await run();

    expect((await listings()).map((l) => l.places)).toEqual(places ? [places] : []);
  });

  it("goes a second between boards, as Lever asks", async () => {
    for (const board of ["b1", "b2", "b3"]) await watch("lever", board, [], board);
    await run();

    expect(waits).toEqual([1000, 1000]);
    expect(sources.mostAtOnce).toBe(1);
  });
});

describe("fetching an Ashby board", () => {
  it("saves a recorded board's US Job Listings with their basics", async () => {
    await watch("ashby", "ramp", [], "Ramp");
    sources.answer("ramp", { json: recorded("ashby-board.json") });

    expect(await run()).toEqual({ failure: null });

    const saved = await listings();
    // The third, in Toronto, isn't kept.
    expect(saved).toHaveLength(2);
    expect(saved[0]).toMatchObject({
      title: "Senior Software Engineer, Product Foundations",
      locationText: "Remote (US)",
      places: [{ country: "US" }],
      workMode: "remote",
      salaryText: "$204K - $280K",
      postedAt: new Date("2026-11-17T19:46:00.800Z"),
    });
    expect(saved[0]!.description).toMatch(/^About Ramp\n\nRamp is building/);
    expect(saved[1]).toMatchObject({
      title: "University Grad | Customer Experience Associate",
      companyName: "Ramp",
      locationText: "New York, NY (HQ); San Francisco, CA; Remote (US)",
      // Ashby says it's remote too, but hybrid is more exact.
      workMode: "hybrid",
    });
    expect((await found())[0]).toMatchObject({
      provider: "ashby",
      url: "https://jobs.ashbyhq.com/ramp/a9cb5fd3-1acb-474e-ab7c-b811eeb5b0c2",
    });
  });

  it("leaves out ones that aren't listed publicly", async () => {
    await watch("ashby", "acme", [ashbyJob("a"), ashbyJob("b", { isListed: false })]);
    await run();

    expect((await listings()).map((l) => l.title)).toEqual(["Engineer a"]);
  });

  it("reads the address when the location's name isn't a place", async () => {
    const address = (addressLocality: string, addressCountry: string) => ({
      location: "Headquarters",
      address: { postalAddress: { addressLocality, addressCountry } },
    });
    await watch("ashby", "acme", [
      ashbyJob("a", address("Denver", "United States")),
      ashbyJob("b", address("Lyon", "France")),
    ]);
    await run();

    expect((await listings()).map((l) => [l.title, l.places])).toEqual([
      ["Engineer a", [{ city: "Denver", state: "CO", country: "US" }]],
    ]);
  });

  it("leaves out pay the company chose not to show", async () => {
    const compensation = { scrapeableCompensationSalarySummary: "$1 - $2" };
    const hidden = { compensation, shouldDisplayCompensationOnJobPostings: false };
    await watch("ashby", "acme", [ashbyJob("a", hidden)]);
    await run();

    expect((await listings())[0]!.salaryText).toBeNull();
  });
});

it.each(["lever", "ashby"] as const)(
  "saves none of a %s board in a format it doesn't know",
  async (provider) => {
    await watch(provider, "acme", [{ id: "x" }]);

    expect((await run()).failure).not.toBeNull();
    expect(await listings()).toEqual([]);
    expect(await recordOf("acme")).toMatchObject({
      outcome: "failed",
      error: expect.stringMatching(/Unexpected/),
    });
  },
);

describe("one job on two Job Sources", () => {
  // A Greenhouse board has the first; later a Lever board of the same company lists the second.
  async function foundTwice(
    first: { title?: string; location?: string; company?: string },
    second: { title?: string; location?: string; company?: string },
  ) {
    const title = "Data Engineer";
    const job = greenhouseJob(1, { title, location: { name: first.location ?? "Austin, TX" } });
    await watch("greenhouse", "first", [{ ...job, title: first.title ?? title }], first.company);
    await run();
    const categories = { location: second.location ?? "Austin, TX" };
    const copy = leverJob("a", { text: second.title ?? title, categories, description: "<p>Reworded.</p>" });
    await watch("lever", "second", [copy], second.company);
    await run();
  }

  it.each([
    ["the same", {}, {}],
    ["companies spelled differently", { company: "Acme" }, { company: "ACME, Inc." }],
    ["titles spelled differently", { title: "Sr. Full-Stack Engineer" }, { title: "Sr Full Stack engineer" }],
    ["a city and its state", {}, { location: "Texas" }],
    ["a city and its country", {}, { location: "United States" }],
    ["one place in common", { location: "Austin, TX; Reno, NV" }, { location: "Denver, CO; Reno, NV" }],
    ["remote, in as many words", { location: "Remote" }, { location: "Remote - US" }],
    ["remote in a state", { location: "Remote - Texas" }, { location: "Remote - US" }],
    ["no place given", {}, { location: "Flexible" }],
    ["remote in wider regions", { location: "Remote - North America" }, { location: "Remote - US" }],
  ])("is one Job Listing: %s", async (_, first, second) => {
    await foundTwice(first, second);

    const saved = await listings();
    expect(saved).toHaveLength(1);
    expect((await found()).map((s) => [s.provider, s.jobListingId])).toEqual([
      ["greenhouse", saved[0]!.id],
      ["lever", saved[0]!.id],
    ]);
    expect(await recordOf("second")).toMatchObject({ found: 1, new: 0 });
  });

  it.each([
    ["different companies", { company: "Acme" }, { company: "Acme Labs" }],
    ["different titles", {}, { title: "Senior Data Engineer" }],
    ["languages told apart by punctuation", { title: "C++ Developer" }, { title: "C# Developer" }],
    ["different cities", {}, { location: "Dallas, TX" }],
    ["different states", { location: "Texas" }, { location: "Ohio" }],
    ["an office and remote", {}, { location: "Remote" }],
    ["an office and remote in its state", {}, { location: "Remote - Texas" }],
  ])("is two Job Listings: %s", async (_, first, second) => {
    await foundTwice(first, second);

    expect(await listings()).toHaveLength(2);
  });

  it("stays open until every source has closed it", async () => {
    await foundTwice({}, {});

    lists("greenhouse", "first", []);
    for (let i = 0; i < 3; i++) await run();
    expect((await listings())[0]!.closedAt).toBeNull();

    lists("lever", "second", []);
    for (let i = 0; i < 2; i++) await run();
    expect((await listings())[0]!.closedAt).not.toBeNull();
  });

  it("keeps the first source's wording, without flipping between the two", async () => {
    await foundTwice({}, {});
    for (let i = 0; i < 2; i++) await run();

    expect((await listings())[0]).toMatchObject({ description: "Build things.", wordingChangedAt: null });
  });

  it("takes the other's wording once the first has closed it", async () => {
    await foundTwice({}, {});
    lists("greenhouse", "first", []);
    for (let i = 0; i < 3; i++) await run();

    expect((await listings())[0]!.description).toBe("Reworded.");
  });

  it("isn't matched to a Job Listing that has closed", async () => {
    await watch("greenhouse", "first", [greenhouseJob(1, { title: "Cook" })]);
    await run();
    lists("greenhouse", "first", []);
    for (let i = 0; i < 2; i++) await run();
    await watch("lever", "second", [leverJob("a", { text: "Cook" })]);
    await run();

    expect((await listings()).map((l) => l.closedAt === null)).toEqual([false, true]);
  });

  it("isn't matched to a hand-added Job Listing", async () => {
    const { userId } = await createUserWithSession(testDb.db, clock);
    await testDb.db.insert(jobListings).values({
      kind: "hand_added",
      ownerUserId: userId,
      title: "Cook",
      companyName: "Acme",
      locationText: "Austin, TX",
    });
    await watch("lever", "second", [leverJob("a", { text: "Cook" })]);
    await run();

    expect((await listings()).map((l) => l.kind).sort()).toEqual(["fetched", "hand_added"]);
  });

  it("never combines two Job Listings the app already has", async () => {
    await watch("greenhouse", "first", [greenhouseJob(1, { title: "Cook" })]);
    await run();
    await watch("lever", "second", [leverJob("a", { text: "Head Cook" })]);
    await run();
    lists("lever", "second", [leverJob("a", { text: "Cook" })]);
    await run();

    expect((await listings()).map((l) => l.title)).toEqual(["Cook", "Cook"]);
  });

  it("is found when both boards are first fetched in the same run", async () => {
    await watch("greenhouse", "first", [greenhouseJob(1, { title: "Cook" })]);
    await watch("lever", "second", [leverJob("a", { text: "Cook" })]);
    await run();

    expect(await listings()).toHaveLength(1);
  });

  it("matches two alike on the second board to one of them only", async () => {
    await watch("greenhouse", "first", [greenhouseJob(1, { title: "Cook" })]);
    await run();
    await watch("lever", "second", [leverJob("a", { text: "Cook" }), leverJob("b", { text: "Cook" })]);
    await run();

    expect(await listings()).toHaveLength(2);
  });
});

describe("one job on a company's board and on Remotive", () => {
  const job = greenhouseJob(1, { title: "Data Engineer", location: { name: "Remote - US" } });
  const copy = remotiveJob(1, { title: "Data engineer", company_name: "ACME, Inc.", description: "Copied." });
  const other = remotiveJob(2, { title: "Data engineer", company_name: "Borealis" });

  beforeEach(async () => {
    await addRemoteSources(testDb.db);
    sources.answer("remoteok", { json: [{ legal: "Link back." }] });
    sources.answer("remotive", { json: { jobs: [] } });
  });
  const feedLists = (...jobs: unknown[]) => sources.answer("remotive", { json: { jobs } });

  it.each(["the company's board", "Remotive"])("is one Job Listing, first found on %s", async (first) => {
    if (first === "Remotive") feedLists(copy, other);
    else await watch("greenhouse", "acme", [job]);
    await run();
    if (first === "Remotive") await watch("greenhouse", "acme", [job]);
    else feedLists(copy, other);
    await run();
    await run();

    const saved = await listings();
    expect(saved.map((l) => l.companyName).sort()).toEqual(["Acme", "Borealis"]);
    // The company's own wording, whichever was first.
    const shared = saved.find((l) => l.companyName === "Acme")!;
    expect(shared).toMatchObject({ title: "Data Engineer", closedAt: null });
    expect(shared.description).not.toBe("Copied.");
    const providers = (await found()).filter((s) => s.jobListingId === shared.id).map((s) => s.provider);
    expect(providers.sort()).toEqual(["greenhouse", "remotive"]);
  });

  it("takes Remotive's wording once the company's board drops it", async () => {
    await watch("greenhouse", "acme", [job]);
    feedLists(copy);
    await run();
    lists("greenhouse", "acme", []);
    for (let i = 0; i < 3; i++) await run();

    expect(await listings()).toMatchObject([
      { companyName: "ACME, Inc.", description: "Copied.", closedAt: null },
    ]);
  });
});

describe("jobs alike on one Greenhouse board", () => {
  const cook = (id: number, place: string, internal_job_id: number | null) =>
    greenhouseJob(id, { title: "Cook", location: { name: place }, internal_job_id });

  it("are one Job Listing in all their cities when they share an internal job ID", async () => {
    await watch("greenhouse", "acme", [cook(2, "Dallas, TX", 9), cook(1, "Austin, TX", 9)]);
    await run();
    lists("greenhouse", "acme", [cook(1, "Austin, TX", 9), cook(2, "Dallas, TX", 9)]);
    await run();

    const saved = await listings();
    expect(saved).toHaveLength(1);
    expect(saved[0]).toMatchObject({
      locationText: "Austin, TX; Dallas, TX",
      places: [
        { city: "Austin", state: "TX" },
        { city: "Dallas", state: "TX" },
      ],
      // The board listed them in another order, which isn't a change.
      wordingChangedAt: null,
    });
    expect((await found()).map((s) => s.externalId)).toEqual(["1", "2"]);
  });

  it("gains and loses cities as the board does", async () => {
    await watch("greenhouse", "acme", [cook(1, "Austin, TX", 9)]);
    await run();
    lists("greenhouse", "acme", [cook(1, "Austin, TX", 9), cook(2, "Dallas, TX", 9)]);
    await run();
    expect((await listings()).map((l) => l.locationText)).toEqual(["Austin, TX; Dallas, TX"]);

    lists("greenhouse", "acme", [cook(2, "Dallas, TX", 9)]);
    for (let i = 0; i < 2; i++) await run();
    const saved = await listings();
    expect(saved.map((l) => [l.locationText, l.closedAt])).toEqual([["Dallas, TX", null]]);
  });

  it.each([
    ["have different internal job IDs", 8],
    ["have none", null],
  ])("stay apart when they %s", async (_, other) => {
    await watch("greenhouse", "acme", [cook(1, "Austin, TX", other && 9), cook(2, "Austin, TX", other)]);
    await run();

    expect(await listings()).toHaveLength(2);
  });

  it("stay apart when the app already has both", async () => {
    await watch("greenhouse", "acme", [cook(1, "Austin, TX", 8), cook(2, "Dallas, TX", 9)]);
    await run();
    lists("greenhouse", "acme", [cook(1, "Austin, TX", 9), cook(2, "Dallas, TX", 9)]);
    await run();

    expect((await listings()).map((l) => l.locationText).sort()).toEqual(["Austin, TX", "Dallas, TX"]);
  });
});

describe("a dead board", () => {
  const oneJob = { greenhouse: greenhouseJob(1), lever: leverJob("1"), ashby: ashbyJob("1") };

  it.each(["greenhouse", "lever", "ashby"] as const)(
    "on %s is inactive after 3 days of not found, and its Job Listings close",
    async (provider) => {
      await watch(provider, "acme", [oneJob[provider]]);
      await run();
      sources.answer("acme", { status: 404 });
      // Not found at 0 hours, then every 6 up to 66.
      for (let i = 0; i < 12; i++) await run();
      expect((await company("acme")).status).toBe("active");
      expect((await listings())[0]!.closedAt).toBeNull();

      await run();

      expect((await company("acme")).status).toBe("inactive");
      expect((await listings())[0]!.closedAt).not.toBeNull();
      expect(await recordOf("acme")).toMatchObject({ outcome: "failed", closed: 1 });
      const asked = sources.requests.length;
      await run();
      expect(sources.requests).toHaveLength(asked);
    },
  );

  it.each([
    ["errors", { status: 500 }],
    ["asking to try later", { status: 429 }],
    ["an empty board", { json: { jobs: [] } }],
  ])("isn't one that's been %s for days", async (_, reply) => {
    await watch("greenhouse", "acme", []);
    sources.answer("acme", reply);
    for (let i = 0; i < 16; i++) await run();

    expect((await company("acme")).status).toBe("active");
  });

  it("has its 3 days start over when it's found again", async () => {
    await watch("greenhouse", "acme", []);
    for (let i = 0; i < 2; i++) {
      sources.answer("acme", { status: 404 });
      for (let j = 0; j < 8; j++) await run();
      lists("greenhouse", "acme", []);
      await run();
    }

    expect((await company("acme")).status).toBe("active");
  });

  it("leaves a Job Listing open that another board still lists", async () => {
    await watch("greenhouse", "acme", [greenhouseJob(1, { title: "Cook" })]);
    await run();
    await watch("lever", "other", [leverJob("a", { text: "Cook" })]);
    sources.answer("acme", { status: 404 });
    for (let i = 0; i < 14; i++) await run();

    expect((await company("acme")).status).toBe("inactive");
    expect((await listings()).map((l) => l.closedAt)).toEqual([null]);
  });
});

describe("a board of over 2,000 Job Listings", () => {
  // Job n is newer the larger n is.
  const job = (n: number, overrides = {}) =>
    greenhouseJob(n, {
      first_published: new Date(Date.UTC(2026, 0, 1) + n * HOUR_MS).toISOString(),
      ...overrides,
    });
  const jobs = (count: number) => Array.from({ length: count }, (_, i) => job(i + 1));
  const isOpen = async (id: number) => {
    const rows = await testDb.db
      .select({ closedAt: jobListingSources.closedAt })
      .from(jobListingSources)
      .where(eq(jobListingSources.externalId, String(id)));
    return rows.some((r) => r.closedAt === null);
  };

  it("keeps the newest 2,000, and is marked cut off until it's smaller", async () => {
    await watch("greenhouse", "acme", jobs(2000));
    await run();
    expect((await company("acme")).cutOff).toBe(false);
    expect(await recordOf("acme")).toMatchObject({ new: 2000 });

    lists("greenhouse", "acme", jobs(2002));
    await run();
    expect((await company("acme")).cutOff).toBe(true);
    expect([await isOpen(2002), await isOpen(1)]).toEqual([true, true]);
    await run();
    // Pushed past the cap, the oldest are missing like any other.
    expect([await isOpen(2), await isOpen(3)]).toEqual([false, true]);

    lists("greenhouse", "acme", jobs(5));
    await run();
    expect((await company("acme")).cutOff).toBe(false);
  });

  it("counts only US and remote ones", async () => {
    const abroad = job(3000, { location: { name: "London" } });
    await watch("greenhouse", "acme", [abroad, ...jobs(2000)]);
    await run();

    expect((await company("acme")).cutOff).toBe(false);
    expect(await isOpen(1)).toBe(true);
  });
});
