import { copyDemoSeed, DEMO_LIFETIME_MS } from "@ardua/core";
import {
  applications,
  demoIpCounts,
  fileDeletions,
  jobListings,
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
  await copyDemoSeed(testDb.db, userId, now);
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
