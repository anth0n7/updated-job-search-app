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
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  greenhouseJob,
  remoteokJob,
  remotiveJob,
  type FakeClock,
  type FakeJobSources,
  type TestDatabase,
} from "@ardua/core/testing";
import { asc, eq } from "drizzle-orm";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runFetchJob } from "./fetch-run.ts";

// Remotive and RemoteOK: one list each of many companies' remote Job Listings.

const recorded = (name: string) =>
  JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), "utf8")) as unknown;
const HOUR_MS = 60 * 60 * 1000;

let testDb: TestDatabase;
let clock: FakeClock;
let sources: FakeJobSources;

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
beforeEach(async () => {
  for (const table of [jobListings, watchedCompanies, remoteSources, fetchRuns])
    await testDb.db.delete(table);
  await addRemoteSources(testDb.db);
  clock = createFakeClock(new Date("2026-12-11T12:17:00Z"));
  sources = createFakeJobSources();
  listRemotive();
  listRemoteok();
});

const listRemotive = (...jobs: unknown[]) => sources.answer("remotive", { json: { jobs } });
const listRemoteok = (...jobs: unknown[]) =>
  sources.answer("remoteok", { json: [{ last_updated: 1, legal: "Link back." }, ...jobs] });

const run = () =>
  runFetchJob({
    db: testDb.db,
    clock,
    fetcher: sources.fetcher,
    wait: async (ms) => clock.advance(ms),
    logger: createLogger(() => {}),
  });
async function runAt(time: string) {
  clock.set(new Date(time));
  return run();
}

const listings = () => testDb.db.select().from(jobListings).orderBy(asc(jobListings.title));
async function openTitles() {
  return (await listings()).filter((l) => l.closedAt === null).map((l) => l.title);
}

// The last run's record of one Job Source.
async function recordOf(board: string) {
  const runs = await testDb.db.select().from(fetchRuns).orderBy(asc(fetchRuns.startedAt));
  const records = await testDb.db
    .select()
    .from(fetchRunSources)
    .where(eq(fetchRunSources.fetchRunId, runs.at(-1)!.id));
  return records.find((r) => r.board === board);
}

describe("fetching Remotive", () => {
  it("saves a recorded answer's US and worldwide Job Listings, with the page to credit", async () => {
    sources.answer("remotive", { json: recorded("remotive") });

    expect(await run()).toEqual({ failure: null });

    const saved = await listings();
    // The third is for Europe only.
    expect(saved).toMatchObject([
      {
        kind: "fetched",
        title: "Inside Sales Contractor",
        companyName: "Credit Wellness, LLC",
        companyDomain: null,
        locationText: "Worldwide",
        workMode: "remote",
        salaryText: "OTE $25k - $35k",
        postedAt: new Date("2026-12-08T21:48:02Z"),
        closedAt: null,
      },
      {
        title: expect.stringContaining("Patient Care Advocate"),
        locationText: "USA",
        places: [{ country: "US" }],
        salaryText: "$25k - $35k",
      },
    ]);
    expect(saved[0]!.description).toContain("About Us");
    expect(saved[0]!.description).not.toMatch(/[<>]/);
    const found = await testDb.db.select().from(jobListingSources);
    expect(found.find((s) => s.jobListingId === saved[0]!.id)).toMatchObject({
      provider: "remotive",
      externalId: "2086540",
      url: "https://remotive.com/remote-jobs/sales/inside-sales-contractor-2086540",
    });
    expect(await recordOf("remotive")).toMatchObject({ outcome: "fetched", found: 2, new: 2 });
  });
});

describe("fetching RemoteOK", () => {
  it("saves a recorded answer's US Job Listings and ones that name no place, with the page to credit", async () => {
    sources.answer("remoteok", { json: recorded("remoteok") });

    expect(await run()).toEqual({ failure: null });

    const saved = await listings();
    // The other two are for the UK only.
    expect(saved).toMatchObject([
      {
        title: "Business Operations & Admin Coordinator",
        companyName: "D2B",
        locationText: null,
        workMode: "remote",
        salaryText: null,
      },
      {
        title: "Sr. Financial Analyst",
        companyName: "EVERSANA",
        locationText: "US Only",
        places: [{ country: "US" }],
        workMode: "remote",
        salaryText: "$86,000 – $100,000",
        postedAt: new Date("2026-12-10T04:40:16Z"),
      },
    ]);
    const found = await testDb.db.select().from(jobListingSources);
    expect(found.find((s) => s.jobListingId === saved[1]!.id)).toMatchObject({
      provider: "remoteok",
      externalId: "1138843",
      url: "https://remoteOK.com/remote-jobs/remote-sr-financial-analyst-eversana-1138843",
    });
  });

  it("mends its garbled accents and punctuation", async () => {
    sources.answer("remoteok", { json: recorded("remoteok") });
    await run();

    const description = (await listings())[1]!.description!;
    expect(description).toContain("At EVERSANA®, we are proud");
    expect(description).toContain("We’re fueled by our vision");
  });

  it("leaves out the note that names the reader's network address, which differs with every fetch", async () => {
    const note = (tag: string) =>
      remoteokJob(1, {
        description: `<p>Build things.</p><br/><br/>Please mention the word **${tag}** and tag ${tag} when applying to show you read the job post completely (#${tag}). This is a beta feature.`,
      });
    listRemoteok(note("RMTkyLjAuMi4x"));
    await run();
    listRemoteok(note("RMTkyLjAuMi4y"));
    await run();

    const [saved] = await listings();
    expect(saved).toMatchObject({ description: "Build things.", wordingChangedAt: null });
  });
});

describe("where a remote Job Listing is", () => {
  it.each([
    ["USA, Canada, USA timezones", "remote"],
    ["Worldwide", "remote"],
    ["", "remote"],
    // Can't be read, so it's kept to be checked.
    ["Zubrowka", null],
  ])("keeps %j", async (place, workMode) => {
    listRemotive(remotiveJob(1, { candidate_required_location: place }));
    await run();

    expect(await listings()).toMatchObject([{ workMode }]);
  });

  it.each(["UK Only", "Europe, EMEA, Germany, European timezones", "LATAM", "Bangalore, India - Remote"])(
    "leaves out %j",
    async (place) => {
      listRemoteok(remoteokJob(1, { location: place }));
      await run();

      expect(await listings()).toEqual([]);
    },
  );
});

describe("closing", () => {
  it("keeps one that's no longer listed until 30 days after it was posted", async () => {
    listRemoteok(remoteokJob(1, { date: "2026-12-10T00:00:00+00:00" }));
    await run();
    listRemoteok();
    await runAt("2026-12-20T00:00:00Z");
    await runAt("2027-01-08T23:59:00Z");
    expect(await openTitles()).toEqual(["Remote Engineer 1"]);

    await runAt("2027-01-09T00:00:00Z");

    expect(await openTitles()).toEqual([]);
    expect((await listings())[0]!.closedAt).toEqual(clock.now());
    expect(await recordOf("remoteok")).toMatchObject({ found: 0, closed: 1 });
  });

  it("keeps one past 30 days while it's still listed, and closes it once it isn't", async () => {
    const job = remotiveJob(1, { publication_date: "2026-11-01T00:00:00" });
    listRemotive(job);
    await run();
    await runAt("2027-01-20T00:00:00Z");
    expect(await openTitles()).toEqual(["Remote Engineer 1"]);

    listRemotive();
    await runAt("2027-01-20T06:00:00Z");

    expect(await openTitles()).toEqual([]);
  });

  it("closes one it already knows has gone, even when the fetch fails, but not one it doesn't", async () => {
    const posted = { date: "2026-12-10T00:00:00+00:00" };
    listRemoteok(remoteokJob(1, posted), remoteokJob(2, posted));
    await run();
    listRemoteok(remoteokJob(1, posted));
    await runAt("2026-12-12T00:00:00Z");
    sources.answer("remoteok", { status: 500 });

    await runAt("2027-02-01T00:00:00Z");

    expect(await openTitles()).toEqual(["Remote Engineer 1"]);
  });

  it("reopens the same one when it's listed again", async () => {
    const job = remoteokJob(1, { date: "2026-12-10T00:00:00+00:00" });
    listRemoteok(job);
    await run();
    const [before] = await listings();
    listRemoteok();
    await runAt("2027-01-10T00:00:00Z");
    expect(await openTitles()).toEqual([]);
    listRemoteok(job);

    await runAt("2027-01-10T06:00:00Z");

    expect(await listings()).toMatchObject([{ id: before!.id, closedAt: null }]);
    expect(await recordOf("remoteok")).toMatchObject({ found: 1, new: 0 });
  });

  it("leaves company boards' Job Listings to their own rule", async () => {
    await testDb.db
      .insert(watchedCompanies)
      .values({ provider: "greenhouse", board: "acme", companyName: "Acme" });
    sources.answer("acme", {
      json: { jobs: [greenhouseJob(1, { first_published: "2026-01-01T00:00:00Z" })] },
    });
    listRemotive(remotiveJob(1));
    await run();
    sources.answer("acme", { status: 500 });

    await run();

    expect(await openTitles()).toEqual(["Engineer 1", "Remote Engineer 1"]);
  });
});

describe("edits", () => {
  it("saves a changed description and marks the wording changed", async () => {
    listRemotive(remotiveJob(1));
    await run();
    clock.advance(6 * HOUR_MS);
    listRemotive(remotiveJob(1, { description: "<p>Build other things.</p>" }));

    await run();

    expect(await listings()).toMatchObject([
      { description: "Build other things.", wordingChangedAt: clock.now() },
    ]);
    expect(await recordOf("remotive")).toMatchObject({ new: 0, changed: 1 });
  });
});

describe("one that fails", () => {
  it.each([
    ["Remotive", "remotive", { json: { jobs: [remotiveJob(7), { ...remotiveJob(8), title: null }] } }],
    ["RemoteOK", "remoteok", { json: [{ legal: "Link back." }, remoteokJob(7), { id: "8" }] }],
  ])("saves none of %s's when one job is malformed, and the other's all the same", async (_, name, reply) => {
    listRemotive(remotiveJob(1));
    listRemoteok(remoteokJob(1));
    sources.answer(name, reply);

    await run();

    expect(await openTitles()).toEqual(["Remote Engineer 1"]);
    expect(await recordOf(name)).toMatchObject({ outcome: "failed", found: 0 });
  });

  it("fails the run, being the whole of a provider", async () => {
    sources.answer("remotive", { status: 500 });

    expect((await run()).failure).toBe("Every remotive board failed");
  });
});
