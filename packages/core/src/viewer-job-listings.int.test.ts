import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { applications, jobListings } from "./db/schema.ts";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
} from "./testing/index.ts";
import type { Viewer } from "./viewer.ts";
import { SAMPLE_DATES_ANCHOR, viewerJobListings } from "./viewer-job-listings.ts";

let testDb: TestDatabase;
const clock = createFakeClock(new Date("2026-12-01T12:00:00Z"));
const HOUR_MS = 60 * 60 * 1000;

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

async function listing(
  title: string,
  kind: "fetched" | "hand_added" | "sample",
  { owner, postedAt }: { owner?: Viewer; postedAt?: Date } = {},
) {
  await testDb.db
    .insert(jobListings)
    .values({ title, companyName: "Acme", kind, ownerUserId: owner?.userId ?? null, postedAt });
}

async function seenBy(viewer: Viewer) {
  const listings = viewerJobListings(testDb.db, viewer);
  return testDb.db.select({ title: listings.title, postedAt: listings.postedAt }).from(listings);
}

async function titlesSeenBy(viewer: Viewer) {
  return (await seenBy(viewer)).map((r) => r.title).sort();
}

async function postedAtSeenBy(viewer: Viewer, title: string) {
  const row = (await seenBy(viewer)).find((r) => r.title === title);
  return row?.postedAt;
}

describe("the Job Listings an account sees", () => {
  it("shows fetched ones to everyone, hand-added ones to their owner, and sample ones to Demo Accounts only", async () => {
    const alex = await account("real");
    const blair = await account("real");
    const demo = await account("demo");
    const otherDemo = await account("demo");
    await listing("Fetched", "fetched");
    await listing("Sample", "sample");
    await listing("Alex's own", "hand_added", { owner: alex });
    await listing("Demo's own", "hand_added", { owner: demo });

    expect(await titlesSeenBy(alex)).toEqual(["Alex's own", "Fetched"]);
    expect(await titlesSeenBy(blair)).toEqual(["Fetched"]);
    expect(await titlesSeenBy(demo)).toEqual(["Demo's own", "Fetched", "Sample"]);
    expect(await titlesSeenBy(otherDemo)).toEqual(["Fetched", "Sample"]);
  });

  it("leaves out closed ones, except, when asked, those the viewer has an Application for", async () => {
    const alex = await account("real");
    const blair = await account("real");
    await listing("Closed", "fetched");
    const [closed] = await testDb.db
      .update(jobListings)
      .set({ closedAt: clock.now() })
      .where(eq(jobListings.title, "Closed"))
      .returning();
    await testDb.db.insert(applications).values({
      userId: alex.userId,
      jobListingId: closed!.id,
      stage: "saved",
      createdAt: clock.now(),
      updatedAt: clock.now(),
    });

    const titles = async (viewer: Viewer, closedToo: boolean) => {
      const listings = viewerJobListings(testDb.db, viewer, { closedToo });
      return (await testDb.db.select({ title: listings.title }).from(listings)).map((r) => r.title);
    };
    expect(await titles(alex, false)).not.toContain("Closed");
    expect(await titles(alex, true)).toContain("Closed");
    expect(await titles(blair, true)).not.toContain("Closed");
  });

  it("refuses a hand-added Job Listing without an owner, or any other with one", async () => {
    const alex = await account("real");

    await expect(listing("Ownerless", "hand_added")).rejects.toThrow();
    await expect(listing("Owned sample", "sample", { owner: alex })).rejects.toThrow();
  });

  it("dates a sample Job Listing relative to when the Demo Account was created", async () => {
    // Stored 5 hours before the anchor, so a Demo Account sees it 5 hours before its own creation.
    await listing("Dated sample", "sample", {
      postedAt: new Date(SAMPLE_DATES_ANCHOR.getTime() - 5 * HOUR_MS),
    });
    const early = await account("demo");
    clock.advance(2 * 24 * HOUR_MS);
    const later = await account("demo");

    expect(await postedAtSeenBy(early, "Dated sample")).toEqual(
      new Date(early.createdAt.getTime() - 5 * HOUR_MS),
    );
    expect(await postedAtSeenBy(later, "Dated sample")).toEqual(
      new Date(later.createdAt.getTime() - 5 * HOUR_MS),
    );
  });

  it("leaves a fetched Job Listing's date as it was posted, for Demo Accounts too", async () => {
    const posted = new Date("2026-11-20T09:30:00Z");
    await listing("Dated fetched", "fetched", { postedAt: posted });

    expect(await postedAtSeenBy(await account("demo"), "Dated fetched")).toEqual(posted);
    expect(await postedAtSeenBy(await account("real"), "Dated fetched")).toEqual(posted);
  });
});
