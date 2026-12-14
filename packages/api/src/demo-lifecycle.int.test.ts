import {
  accounts,
  aiUsage,
  applications,
  certifications,
  demoIpCounts,
  hiddenCompanies,
  hiddenJobListings,
  jobListings,
  matchBatches,
  matchBatchItems,
  pastedDescriptions,
  savedSearches,
  watchedCompanies,
} from "@ardua/core/schema";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import { count, eq, sql } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import {
  TEST_AUTH_SECRET,
  freshClientAddress,
  sessionCookieFor,
  startDemo,
  testLogger,
  userIdFromCookie,
} from "./testing.ts";

let testDb: TestDatabase;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());
const HOUR_MS = 60 * 60 * 1000;

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

function app() {
  return createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    logger: testLogger,
  });
}

describe("an expired Demo Account", () => {
  it("is refused by the API once 24 hours have passed", async () => {
    const cookie = await startDemo(app());
    expect((await request(app()).get("/api/job-listings").set("Cookie", cookie)).status).toBe(200);

    clock.advance(24 * HOUR_MS);

    const res = await request(app()).get("/api/job-listings").set("Cookie", cookie);
    expect(res.status).toBe(401);
    expect(res.body).toEqual({ error: "This demo has ended", code: "demo_expired" });

    const session = await request(app()).get("/api/session").set("Cookie", cookie);
    expect(session.body).toEqual({ viewer: null, signInWithGoogle: false });
  });
});

// A live Match the Demo Account used, as the AI gateway records it.
async function recordLiveMatch(userId: string) {
  const [listing] = await testDb.db
    .select({ id: jobListings.id })
    .from(jobListings)
    .where(eq(jobListings.kind, "sample"))
    .limit(1);
  await testDb.db.insert(aiUsage).values({
    at: clock.now(),
    userId,
    accountKind: "demo",
    purpose: "demo_live_match",
    jobListingId: listing!.id,
    model: "claude-haiku-5-5",
    reservedCostMicroUsd: 2_000,
    actualCostMicroUsd: 1_500,
    status: "settled",
  });
}

async function applicationCount(userId: string) {
  const [r] = await testDb.db
    .select({ n: count() })
    .from(applications)
    .where(eq(applications.userId, userId));
  return r!.n;
}

describe("demo status", () => {
  it("shows when the demo ends and how many live Matches are left", async () => {
    const cookie = await startDemo(app());
    const userId = await userIdFromCookie(testDb.db, cookie);
    await recordLiveMatch(userId);

    const res = await request(app()).get("/api/demo").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      expiresAt: new Date(clock.now().getTime() + 24 * HOUR_MS).toISOString(),
      liveMatchesLeft: 4,
      liveMatchesPerDemo: 5,
    });
  });

  it("is only for Demo Accounts", async () => {
    const { sessionToken } = await createUserWithSession(testDb.db, clock);

    const res = await request(app()).get("/api/demo").set("Cookie", sessionCookieFor(sessionToken));

    expect(res.status).toBe(403);
  });
});

// Tables of an account's rows that Reset demo keeps, with why.
const KEPT_ON_RESET = {
  sessions: "the visitor stays signed in",
  accounts: "sign-in records, not demo data",
  ai_usage: "used live Matches don't refill",
  match_batches: "Demo Accounts' Matches are never scored ahead of time",
  match_batch_items: "the same",
  watched_companies: "shared by every account; Demo Accounts can't add one",
};

// Every table with a column for the account, and the physical place of each of its rows there: a
// row deleted and made again is somewhere new, even with the same values.
async function rowsOf(userId: string): Promise<Record<string, string[]>> {
  const columns = await testDb.db.execute<{ table: string; column: string }>(
    sql`select table_name as table, column_name as column from information_schema.columns
        where table_schema = 'public' and column_name in ('user_id', 'owner_user_id', 'added_by_user_id')`,
  );
  const rows: Record<string, string[]> = {};
  for (const { table, column } of columns.rows) {
    const found = await testDb.db.execute<{ at: string }>(
      sql`select ctid::text as at from ${sql.identifier(table)} where ${sql.identifier(column)} = ${userId}`,
    );
    rows[table] = found.rows.map((row) => row.at);
  }
  return rows;
}

// Something of the account's in each table the demo's copy leaves empty.
async function everyKindOfRow(userId: string) {
  const now = clock.now();
  const [listing] = await testDb.db
    .select({ id: jobListings.id })
    .from(jobListings)
    .where(eq(jobListings.kind, "sample"))
    .limit(1);
  const jobListingId = listing!.id;
  await testDb.db.insert(accounts).values({
    id: crypto.randomUUID(),
    accountId: "anonymous",
    providerId: "anonymous",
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
  await testDb.db
    .insert(jobListings)
    .values({ kind: "hand_added", ownerUserId: userId, title: "Nurse", companyName: "Acme" });
  await testDb.db
    .insert(watchedCompanies)
    .values({ provider: "lever", board: `demo-${userId}`, companyName: "Acme", addedByUserId: userId });
  await recordLiveMatch(userId);
  const [usage] = await testDb.db.select().from(aiUsage).where(eq(aiUsage.userId, userId));
  const [batch] = await testDb.db.insert(matchBatches).values({ userId, sentAt: now }).returning();
  await testDb.db.insert(matchBatchItems).values({
    batchId: batch!.id,
    userId,
    jobListingId,
    usageId: usage!.id,
    questionHash: "x",
    at: now,
  });
}

describe("Reset demo", () => {
  it("replaces the personal rows but keeps the account, its expiry, and its used live Matches", async () => {
    const cookie = await startDemo(app());
    const userId = await userIdFromCookie(testDb.db, cookie);
    const before = await request(app()).get("/api/demo").set("Cookie", cookie);
    const seededApplications = await applicationCount(userId);
    // The visitor's edits: an Application deleted and a Saved Search renamed.
    const [first] = await testDb.db
      .select()
      .from(applications)
      .where(eq(applications.userId, userId))
      .limit(1);
    await testDb.db.delete(applications).where(eq(applications.id, first!.id));
    await testDb.db.update(savedSearches).set({ name: "Edited" }).where(eq(savedSearches.userId, userId));
    await recordLiveMatch(userId);
    clock.advance(3 * HOUR_MS);

    const res = await request(app()).post("/api/demo/reset").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(await applicationCount(userId)).toBe(seededApplications);
    const searches = await testDb.db.select().from(savedSearches).where(eq(savedSearches.userId, userId));
    expect(searches.map((s) => s.name)).not.toContain("Edited");
    const after = await request(app()).get("/api/demo").set("Cookie", cookie);
    expect(after.body).toEqual({ ...before.body, liveMatchesLeft: 4 });
    expect((await request(app()).get("/api/job-listings").set("Cookie", cookie)).status).toBe(200);
  });

  it("starts the New tab over, as on a first visit", async () => {
    const cookie = await startDemo(app());
    const newCount = async () =>
      (await request(app()).get("/api/job-listings?tab=new").set("Cookie", cookie)).body.counts.new as number;
    expect(await newCount()).toBeGreaterThan(0);
    clock.advance(2 * HOUR_MS);
    expect(await newCount()).toBe(0);

    await request(app()).post("/api/demo/reset").set("Cookie", cookie).expect(200);

    // What arrived in the 3 days before now, as on the first visit.
    expect(await newCount()).toBeGreaterThan(0);
  });

  it("clears every table of the visitor's rows, apart from those kept on purpose", async () => {
    const cookie = await startDemo(app());
    const userId = await userIdFromCookie(testDb.db, cookie);
    await everyKindOfRow(userId);
    const before = await rowsOf(userId);
    // Each table is the account's, so a new one that isn't here needs a row in everyKindOfRow.
    expect(Object.entries(before).filter(([, rows]) => rows.length === 0)).toEqual([]);

    expect((await request(app()).post("/api/demo/reset").set("Cookie", cookie)).status).toBe(200);

    const after = await rowsOf(userId);
    const kept = Object.keys(KEPT_ON_RESET);
    for (const [table, rows] of Object.entries(before)) {
      const left = rows.filter((row) => after[table]!.includes(row));
      expect([table, left], table).toEqual([table, kept.includes(table) ? rows : []]);
    }
  });

  it("is refused for an expired Demo Account", async () => {
    const cookie = await startDemo(app());
    clock.advance(25 * HOUR_MS);

    const res = await request(app()).post("/api/demo/reset").set("Cookie", cookie);

    expect(res.status).toBe(401);
  });
});

describe("creating Demo Accounts", () => {
  const createFrom = (address: string) => request(app()).post("/api/demo").set("X-Real-IP", address);

  it("allows at most 5 per client address per hour, counted without storing the address", async () => {
    const address = freshClientAddress();
    for (let i = 0; i < 5; i++) {
      expect((await createFrom(address)).status).toBe(201);
      clock.advance(5 * 60 * 1000);
    }

    const refused = await createFrom(address);
    expect(refused.status).toBe(429);
    expect(refused.body).toEqual({
      error: "Too many demos from your network. Try again in an hour.",
      code: "demo_ip_limit",
    });
    expect((await createFrom(freshClientAddress())).status).toBe(201);

    const stored = await testDb.db.select({ ipHash: demoIpCounts.ipHash }).from(demoIpCounts);
    expect(stored.some((r) => r.ipHash.includes(address))).toBe(false);

    clock.advance(40 * 60 * 1000);
    expect((await createFrom(address)).status).toBe(201);
  });

  it("counts IPv6 clients by their /64 network, which one connection usually holds whole", async () => {
    clock.advance(2 * HOUR_MS);
    for (let i = 1; i <= 5; i++) {
      expect((await createFrom(`2001:db8:aa:1::${i}`)).status).toBe(201);
    }

    expect((await createFrom("2001:db8:aa:1:ffff:1:2:3")).status).toBe(429);
    expect((await createFrom("2001:db8:aa:2::1")).status).toBe(201);
  });

  // Runs last: it fills the demo up.
  it("allows at most 200 active Demo Accounts overall", async () => {
    clock.advance(25 * HOUR_MS); // every earlier demo has expired
    const expiresAt = new Date(clock.now().getTime() + 24 * HOUR_MS);
    for (let i = 0; i < 200; i++) {
      await createUserWithSession(testDb.db, clock, { kind: "demo", expiresAt });
    }

    const refused = await createFrom(freshClientAddress());
    expect(refused.status).toBe(429);
    expect(refused.body).toEqual({
      error: "The demo is full right now. Try again later.",
      code: "demo_full",
    });

    clock.advance(24 * HOUR_MS);
    expect((await createFrom(freshClientAddress())).status).toBe(201);
  });
});
