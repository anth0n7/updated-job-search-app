import { addRemoteSources, createLogger, fetchAll } from "@ardua/core";
import { jobListings, matches } from "@ardua/core/schema";
import {
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  createUserWithSession,
  remoteokJob,
  remotiveJob,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type { JobDetails } from "@ardua/shared";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET, testLogger } from "./testing.ts";

// Job Listings from Remotive and RemoteOK, as Users see them: credited, and re-checked when opened.

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;
let testDb: TestDatabase;
let clock: ReturnType<typeof createFakeClock>;
let sources: ReturnType<typeof createFakeJobSources>;

beforeEach(async () => {
  testDb = await createTestDatabase();
  clock = createFakeClock(new Date("2026-12-11T06:17:00Z"));
  sources = createFakeJobSources();
  await addRemoteSources(testDb.db);
});
afterEach(async () => {
  await testDb.destroy();
});

const app = () =>
  createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    jobSourceFetcher: sources.fetcher,
    logger: testLogger,
  });
const get = (path: string, cookie: string) => request(app()).get(path).set("Cookie", cookie);

const listRemotive = (...jobs: unknown[]) => sources.answer("remotive", { json: { jobs } });
const listRemoteok = (...jobs: unknown[]) =>
  sources.answer("remoteok", { json: [{ legal: "Link back." }, ...jobs] });

// Fetches both, then forgets the requests it took.
async function fetchNow() {
  await fetchAll({
    db: testDb.db,
    clock,
    fetcher: sources.fetcher,
    wait: async () => {},
    logger: createLogger(() => {}),
    runUrl: null,
  });
  sources.requests.length = 0;
}

const onlyId = async () => (await testDb.db.select().from(jobListings))[0]!.id;

async function signIn() {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
  return { userId, cookie: sessionCookieFor(sessionToken) };
}

const open = async (id: string, cookie: string) =>
  (await get(`/api/job-listings/${id}`, cookie).expect(200)).body as JobDetails;

describe("credit", () => {
  it.each([
    ["remotive", "https://remotive.com/remote-jobs/software-development/remote-engineer-1"],
    ["remoteok", "https://remoteOK.com/remote-jobs/remote-engineer-1"],
  ])("comes with a %s Job Listing: on its card, in search and in its details", async (provider, url) => {
    listRemotive(...(provider === "remotive" ? [remotiveJob(1)] : []));
    listRemoteok(...(provider === "remoteok" ? [remoteokJob(1)] : []));
    await fetchNow();
    const id = await onlyId();
    const { userId, cookie } = await signIn();
    await testDb.db.insert(matches).values({
      userId,
      jobListingId: id,
      label: "good",
      isTargetRole: true,
      missedMustHaves: 0,
      hasConflict: false,
      checklistVersion: 1,
      checklist: { location: { quote: "" }, requirements: [] } as never,
      scoredAt: clock.now(),
    });

    for (const path of ["/api/job-listings", "/api/job-listings?keywords=engineer"]) {
      const { body } = await get(path, cookie).expect(200);
      expect(body.jobListings).toMatchObject([{ id, credits: [{ provider, url }] }]);
    }
    await testDb.db.delete(matches);
    expect((await open(id, cookie)).sources).toMatchObject([{ provider, url }]);
  });
});

describe("opening one that hasn't been checked for 7 days", () => {
  beforeEach(async () => {
    listRemotive();
    listRemoteok(remoteokJob(1));
    await fetchNow();
    listRemoteok(remoteokJob(1, { description: "<p>Build other things.</p>" }));
  });

  it("fetches it again and shows what it says now", async () => {
    clock.advance(7 * DAY_MS + HOUR_MS);
    const { cookie } = await signIn();

    const details = await open(await onlyId(), cookie);

    expect(details.description).toBe("Build other things.");
    expect(details.sources).toMatchObject([{ lastSeenAt: clock.now().toISOString() }]);
    expect(sources.requests.map((r) => r.board)).toEqual(["remoteok"]);
    const [saved] = await testDb.db.select().from(jobListings);
    expect(saved!.wordingChangedAt).toEqual(clock.now());
  });

  it("shows it closed at once when the new fetch closes it", async () => {
    listRemoteok();
    clock.advance(31 * DAY_MS);
    const { cookie } = await signIn();

    const details = await open(await onlyId(), cookie);

    expect(details.closedAt).toBe(clock.now().toISOString());
    expect(sources.requests.map((r) => r.board)).toEqual(["remoteok"]);
  });

  it("doesn't fetch one checked more recently", async () => {
    clock.advance(7 * DAY_MS - HOUR_MS);
    const { cookie } = await signIn();

    expect((await open(await onlyId(), cookie)).description).toBe("Build things.");
    expect(sources.requests).toEqual([]);
  });

  it("shows it as it was when it can't be fetched, trying once, and not again for 6 hours", async () => {
    sources.answer("remoteok", { status: 500 });
    clock.advance(8 * DAY_MS);
    const { cookie } = await signIn();
    const id = await onlyId();

    for (let i = 0; i < 3; i++) expect((await open(id, cookie)).description).toBe("Build things.");
    expect(sources.requests).toHaveLength(1);

    clock.advance(6 * HOUR_MS);
    await open(id, cookie);
    expect(sources.requests).toHaveLength(1);
    clock.advance(60_000);
    await open(id, cookie);
    expect(sources.requests).toHaveLength(2);
  });

  it("never fetches for a Demo Account", async () => {
    clock.advance(8 * DAY_MS);

    await open(await onlyId(), await startDemo(app()));

    expect(sources.requests).toEqual([]);
  });
});
