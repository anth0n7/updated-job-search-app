import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobListings } from "./db/schema.ts";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
} from "./testing/index.ts";
import { visibleTo } from "./visibility.ts";
import type { Viewer } from "./viewer.ts";

let testDb: TestDatabase;
const clock = createFakeClock(new Date("2026-12-01T12:00:00Z"));

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

async function account(kind: Viewer["kind"]): Promise<Viewer> {
  const { userId } = await createUserWithSession(testDb.db, clock, { kind });
  return { userId, name: "Test", kind, expiresAt: null, createdAt: clock.now() };
}

async function listing(title: string, kind: "fetched" | "hand_added" | "sample", owner?: Viewer) {
  await testDb.db
    .insert(jobListings)
    .values({ title, companyName: "Acme", kind, ownerUserId: owner?.userId ?? null });
}

async function titlesVisibleTo(viewer: Viewer) {
  const rows = await testDb.db
    .select({ title: jobListings.title })
    .from(jobListings)
    .where(visibleTo(viewer));
  return rows.map((r) => r.title).sort();
}

describe("which Job Listings an account may see", () => {
  it("shows fetched ones to everyone, hand-added ones to their owner, and sample ones to Demo Accounts only", async () => {
    const alex = await account("real");
    const blair = await account("real");
    const demo = await account("demo");
    const otherDemo = await account("demo");
    await listing("Fetched", "fetched");
    await listing("Sample", "sample");
    await listing("Alex's own", "hand_added", alex);
    await listing("Demo's own", "hand_added", demo);

    expect(await titlesVisibleTo(alex)).toEqual(["Alex's own", "Fetched"]);
    expect(await titlesVisibleTo(blair)).toEqual(["Fetched"]);
    expect(await titlesVisibleTo(demo)).toEqual(["Demo's own", "Fetched", "Sample"]);
    expect(await titlesVisibleTo(otherDemo)).toEqual(["Fetched", "Sample"]);
  });

  it("refuses a hand-added Job Listing without an owner, or any other with one", async () => {
    const alex = await account("real");

    await expect(listing("Ownerless", "hand_added")).rejects.toThrow();
    await expect(listing("Owned sample", "sample", alex)).rejects.toThrow();
  });
});
