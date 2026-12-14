import { copyDemoSeed } from "@ardua/core";
import {
  accounts,
  aiUsage,
  certifications,
  fileDeletions,
  hiddenCompanies,
  hiddenJobListings,
  jobListings,
  jobListingSources,
  matchBatches,
  matchBatchItems,
  matches,
  pastedDescriptions,
  resumes,
  users,
  watchedCompanies,
} from "@ardua/core/schema";
import {
  createFakeClock,
  createFakeResumeFiles,
  createTestDatabase,
  createUserWithSession,
  readFixture,
  type FakeResumeFiles,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import { eq, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET, testLogger } from "./testing.ts";

let testDb: TestDatabase;
let files: FakeResumeFiles;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
beforeEach(() => {
  files = createFakeResumeFiles();
});

const app = () =>
  createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    resumeFiles: files,
    logger: testLogger,
  });
const deleteAccount = (cookie: string) => request(app()).delete("/api/account").set("Cookie", cookie);
const upload = (cookie: string) =>
  request(app())
    .post("/api/resumes/file")
    .set("Cookie", cookie)
    .set("Content-Type", "application/octet-stream")
    .set("X-File-Name", "nurse.pdf")
    .send(readFixture("nurse.pdf"))
    .expect(201);

// A User with something in every table that belongs to one.
async function userWithEverything(jobListingId: string) {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
  const cookie = sessionCookieFor(sessionToken);
  const now = clock.now();
  await copyDemoSeed(testDb.db, userId, now, FICTIONAL_DEMO_SEED);
  await upload(cookie);
  await testDb.db.insert(accounts).values({
    id: crypto.randomUUID(),
    accountId: "google-1",
    providerId: "google",
    userId,
    createdAt: now,
    updatedAt: now,
  });
  await testDb.db.insert(certifications).values({ userId, name: "BLS" });
  await testDb.db.insert(hiddenJobListings).values({ userId, jobListingId, hiddenAt: now });
  await testDb.db.insert(hiddenCompanies).values({ userId, companyName: "Acme", hiddenAt: now });
  await testDb.db
    .insert(pastedDescriptions)
    .values({ userId, jobListingId, description: "Pasted.", pastedAt: now });
  const [usage] = await testDb.db
    .insert(aiUsage)
    .values({
      at: now,
      userId,
      accountKind: "real",
      purpose: "match",
      model: "m",
      reservedCostMicroUsd: 5,
      status: "reserved",
      isBatch: true,
    })
    .returning();
  const [batch] = await testDb.db.insert(matchBatches).values({ userId, sentAt: now }).returning();
  await testDb.db.insert(matchBatchItems).values({
    batchId: batch!.id,
    userId,
    jobListingId,
    usageId: usage!.id,
    questionHash: "x",
    at: now,
  });
  return { userId, cookie };
}

// Every table with a user_id, and how many of its rows are this account's.
async function rowsOf(userId: string): Promise<Record<string, number>> {
  const tables = await testDb.db.execute<{ name: string }>(
    sql`select table_name as name from information_schema.columns
        where table_schema = 'public' and column_name in ('user_id', 'owner_user_id', 'added_by_user_id')`,
  );
  const counts: Record<string, number> = {};
  for (const { name } of tables.rows) {
    const { rows } = await testDb.db.execute<{ n: number }>(
      sql`select count(*)::int as n from ${sql.identifier(name)} t where to_jsonb(t) @> ${JSON.stringify({ user_id: userId })}::jsonb
          or to_jsonb(t) @> ${JSON.stringify({ owner_user_id: userId })}::jsonb
          or to_jsonb(t) @> ${JSON.stringify({ added_by_user_id: userId })}::jsonb`,
    );
    counts[name] = rows[0]!.n;
  }
  return counts;
}

async function fetchedListing() {
  const [row] = await testDb.db
    .insert(jobListings)
    .values({ title: "Nurse", companyName: "Acme" })
    .returning({ id: jobListings.id });
  await testDb.db.insert(jobListingSources).values({
    jobListingId: row!.id,
    provider: "greenhouse",
    board: "acme",
    externalId: row!.id,
    url: "https://boards.greenhouse.io/acme/jobs/1",
    firstSeenAt: clock.now(),
    lastSeenAt: clock.now(),
  });
  return row!.id;
}

it("deletes everything personal and its files, and leaves what's shared", async () => {
  const fetched = await fetchedListing();
  const leaving = await userWithEverything(fetched);
  const staying = await userWithEverything(fetched);
  const [handAdded] = await testDb.db
    .select({ id: jobListings.id })
    .from(jobListings)
    .where(eq(jobListings.ownerUserId, leaving.userId));
  const [company] = await testDb.db
    .insert(watchedCompanies)
    .values({ provider: "greenhouse", board: "acme", companyName: "Acme", addedByUserId: leaving.userId })
    .returning({ id: watchedCompanies.id });
  const spent = {
    at: clock.now(),
    userId: leaving.userId,
    accountKind: "real" as const,
    purpose: "match" as const,
    model: "m",
    reservedCostMicroUsd: 5,
    actualCostMicroUsd: 3,
    status: "settled" as const,
  };
  await testDb.db.insert(aiUsage).values([
    { ...spent, jobListingId: fetched },
    { ...spent, jobListingId: handAdded!.id },
  ]);
  const before = await rowsOf(leaving.userId);
  // Each belongs to a User, so a new table that isn't here needs adding to userWithEverything.
  expect(Object.entries(before).filter(([, n]) => n === 0)).toEqual([]);
  const others = await rowsOf(staying.userId);
  expect(files.stored.size).toBe(2);

  const res = await deleteAccount(leaving.cookie);

  expect(res.status).toBe(200);
  expect(res.body).toEqual({ deleted: true });
  expect(res.headers["set-cookie"]?.[0]).toMatch(/session_token=;.*Max-Age=0/);
  expect(new Set(Object.values(await rowsOf(leaving.userId)))).toEqual(new Set([0]));
  expect(await testDb.db.select().from(users).where(eq(users.id, leaving.userId))).toEqual([]);
  expect(await testDb.db.select().from(fileDeletions)).toEqual([]);
  // Only the other User's file is left, and all their rows.
  expect([...files.stored.keys()]).toEqual([expect.stringContaining(staying.userId)]);
  expect(await rowsOf(staying.userId)).toEqual(others);

  expect(await testDb.db.select().from(jobListings).where(eq(jobListings.id, fetched))).toHaveLength(1);
  expect(await testDb.db.select().from(jobListingSources)).toHaveLength(1);
  expect(
    await testDb.db.select().from(watchedCompanies).where(eq(watchedCompanies.id, company!.id)),
  ).toMatchObject([{ companyName: "Acme", addedByUserId: null }]);
  const ledger = await testDb.db.select().from(aiUsage).where(eq(aiUsage.isBatch, false));
  expect(ledger).toHaveLength(2);
  for (const row of ledger) expect(row).toMatchObject({ userId: null, actualCostMicroUsd: 3 });
  expect(ledger.map((row) => row.jobListingId)).toEqual(expect.arrayContaining([fetched, null]));

  expect((await deleteAccount(leaving.cookie)).status).toBe(401);
});

it("gives back what was set aside for its batches, unless Anthropic has them and may have run them", async () => {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
  const cookie = sessionCookieFor(sessionToken);
  const now = clock.now();
  const reserve = async (anthropicId: string | null) => {
    const jobListingId = await fetchedListing();
    const [usage] = await testDb.db
      .insert(aiUsage)
      .values({
        at: now,
        userId,
        accountKind: "real",
        purpose: "match",
        model: "m",
        reservedCostMicroUsd: 5,
        status: "reserved",
        isBatch: true,
        anthropicId,
      })
      .returning();
    const [batch] = await testDb.db
      .insert(matchBatches)
      .values({ userId, sentAt: now, anthropicId })
      .returning();
    await testDb.db.insert(matchBatchItems).values({
      batchId: batch!.id,
      userId,
      jobListingId,
      usageId: usage!.id,
      questionHash: "x",
      at: now,
    });
    return usage!.id;
  };
  const unsent = await reserve(null);
  const sent = await reserve("msgbatch_1");

  expect((await deleteAccount(cookie)).status).toBe(200);

  const statusOf = async (id: string) =>
    (await testDb.db.select().from(aiUsage).where(eq(aiUsage.id, id)))[0]?.status;
  expect(await statusOf(unsent)).toBe("released");
  expect(await statusOf(sent)).toBe("settled");
});

it("keeps a file queued when it can't be deleted yet", async () => {
  const { cookie, userId } = await userWithEverything(await fetchedListing());
  files.failDeletes(true);

  await deleteAccount(cookie).expect(200);

  expect(await testDb.db.select().from(fileDeletions)).toEqual([
    expect.objectContaining({ path: expect.stringContaining(userId) as string }),
  ]);
  expect(await testDb.db.select().from(resumes).where(eq(resumes.userId, userId))).toEqual([]);
});

it("is refused to a Demo Account and to someone signed out", async () => {
  const demo = await startDemo(app());
  expect((await deleteAccount(demo)).status).toBe(403);
  expect(await testDb.db.select().from(matches)).not.toEqual([]);

  expect((await request(app()).delete("/api/account")).status).toBe(401);
});
