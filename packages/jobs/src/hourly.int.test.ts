import { copyDemoSeed, DEMO_LIFETIME_MS } from "@ardua/core";
import {
  applications,
  demoIpCounts,
  fileDeletions,
  hiddenJobListings,
  jobListings,
  jobListingSources,
  matches,
  profiles,
  resumes,
  savedSearches,
  skills,
  users,
} from "@ardua/core/schema";
import {
  createFakeClock,
  createFakeResumeFiles,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import { count, eq, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runHourlyJob } from "./hourly.ts";

let testDb: TestDatabase;
const clock = createFakeClock(new Date("2026-06-01T12:00:00Z"));
const HOUR_MS = 60 * 60 * 1000;

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

async function startDemoAccount(): Promise<string> {
  const now = clock.now();
  const { userId } = await createUserWithSession(testDb.db, clock, {
    kind: "demo",
    expiresAt: new Date(now.getTime() + DEMO_LIFETIME_MS),
  });
  await copyDemoSeed(testDb.db, userId, now, FICTIONAL_DEMO_SEED);
  return userId;
}

async function rows(table: PgTable, where?: SQL): Promise<number> {
  const [r] = await testDb.db.select({ n: count() }).from(table).where(where);
  return r!.n;
}

describe("the hourly job", () => {
  it("deletes expired Demo Accounts with all their personal rows, and nothing else", async () => {
    const expiring = await startDemoAccount();
    clock.advance(2 * HOUR_MS);
    const live = await startDemoAccount();
    const { userId: real } = await createUserWithSession(testDb.db, clock);
    const sampleListings = await rows(jobListings, eq(jobListings.kind, "sample"));

    clock.advance(DEMO_LIFETIME_MS - HOUR_MS);
    await runHourlyJob({ db: testDb.db, clock });

    expect(await rows(users, eq(users.id, expiring))).toBe(0);
    for (const table of [profiles, resumes, skills, savedSearches, applications, matches]) {
      expect(await rows(table, eq((table as typeof profiles).userId, expiring))).toBe(0);
    }
    expect(await rows(jobListings, eq(jobListings.ownerUserId, expiring))).toBe(0);

    expect(await rows(users, eq(users.id, live))).toBe(1);
    expect(await rows(applications, eq(applications.userId, live))).toBeGreaterThan(0);
    expect(await rows(users, eq(users.id, real))).toBe(1);
    expect(await rows(jobListings, eq(jobListings.kind, "sample"))).toBe(sampleListings);
  });
});

describe("the hourly job's demo IP counts", () => {
  it("deletes counts older than 48 hours", async () => {
    const now = clock.now().getTime();
    await testDb.db.insert(demoIpCounts).values([
      { ipHash: "old", at: new Date(now - 49 * HOUR_MS) },
      { ipHash: "recent", at: new Date(now - 47 * HOUR_MS) },
    ]);

    await runHourlyJob({ db: testDb.db, clock });

    const left = await testDb.db.select({ ipHash: demoIpCounts.ipHash }).from(demoIpCounts);
    expect(left.map((r) => r.ipHash)).toEqual(["recent"]);
  });
});

describe("the hourly job's closed Job Listings", () => {
  it("deletes those closed for 30 days with everything about them, unless they have an Application", async () => {
    const now = clock.now();
    const closedFor = (days: number, ms = 0) => new Date(now.getTime() - days * 24 * HOUR_MS + ms);
    const add = async (title: string, closedAt: Date | null) => {
      const [row] = await testDb.db
        .insert(jobListings)
        .values({ title, companyName: "Acme", closedAt })
        .returning({ id: jobListings.id });
      return row!.id;
    };
    const { userId } = await createUserWithSession(testDb.db, clock);
    const old = await add("Closed 30 days", closedFor(30));
    const applied = await add("Closed 90 days, with an Application", closedFor(90));
    await add("Closed almost 30 days", closedFor(30, 1));
    await add("Open", null);
    for (const jobListingId of [old, applied]) {
      await testDb.db.insert(matches).values({
        userId,
        jobListingId,
        label: "good",
        isTargetRole: true,
        missedMustHaves: 0,
        hasConflict: false,
        checklistVersion: 1,
        checklist: {} as never,
        scoredAt: now,
      });
      await testDb.db.insert(hiddenJobListings).values({ userId, jobListingId, hiddenAt: now });
      await testDb.db.insert(jobListingSources).values({
        jobListingId,
        provider: "greenhouse",
        board: "acme",
        externalId: jobListingId,
        url: "https://boards.greenhouse.io/acme/jobs/1",
        firstSeenAt: now,
        lastSeenAt: now,
      });
    }
    await testDb.db
      .insert(applications)
      .values({ userId, jobListingId: applied, stage: "saved", createdAt: now, updatedAt: now });

    await runHourlyJob({ db: testDb.db, clock });

    const left = await testDb.db
      .select({ title: jobListings.title })
      .from(jobListings)
      .where(eq(jobListings.kind, "fetched"));
    expect(left.map((l) => l.title).sort()).toEqual([
      "Closed 90 days, with an Application",
      "Closed almost 30 days",
      "Open",
    ]);
    for (const table of [matches, hiddenJobListings, jobListingSources]) {
      expect(await rows(table, eq((table as typeof matches).jobListingId, old))).toBe(0);
      expect(await rows(table, eq((table as typeof matches).jobListingId, applied))).toBe(1);
    }
    expect(await rows(applications, eq(applications.userId, userId))).toBe(1);
  });
});

describe("the hourly job's file deletions", () => {
  const left = async () => (await testDb.db.select().from(fileDeletions)).map((r) => r.path);

  it("tries every queued file again until it's deleted", async () => {
    const files = createFakeResumeFiles();
    await files.put("resumes/u/a.pdf", Buffer.from("a"), "application/pdf");
    await files.put("resumes/u/kept.pdf", Buffer.from("k"), "application/pdf");
    const queuedAt = clock.now();
    // The second is already gone from the store.
    await testDb.db.insert(fileDeletions).values([
      { path: "resumes/u/a.pdf", queuedAt },
      { path: "resumes/u/b.pdf", queuedAt },
    ]);

    files.failDeletes(true);
    await runHourlyJob({ db: testDb.db, clock, files });
    expect(await left()).toHaveLength(2);

    files.failDeletes(false);
    await runHourlyJob({ db: testDb.db, clock, files });
    expect(await left()).toEqual([]);
    expect([...files.stored.keys()]).toEqual(["resumes/u/kept.pdf"]);
  });

  it("fails when files are waiting and it can't reach the store", async () => {
    await testDb.db.insert(fileDeletions).values({ path: "resumes/u/c.pdf", queuedAt: clock.now() });
    await expect(runHourlyJob({ db: testDb.db, clock })).rejects.toThrow("BLOB_READ_WRITE_TOKEN");
    expect(await left()).toEqual(["resumes/u/c.pdf"]);
  });
});
