// The demo visitors get: the real snapshot. These check it loosely, naming no Job Listing, so a fresh
// snapshot doesn't break them. The other API tests seed the fictional set.
import { REAL_DEMO_SEED, type DemoSeed } from "@ardua/core";
import {
  createFakeClock,
  createTestDatabase,
  FICTIONAL_DEMO_SEED,
  type TestDatabase,
} from "@ardua/core/testing";
import { jobListings } from "@ardua/core/schema";
import type { JobCard } from "@ardua/shared";
import { eq, inArray } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { cookieHeader, freshClientAddress, TEST_AUTH_SECRET, testLogger } from "./testing.ts";

let testDb: TestDatabase;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());
beforeEach(async () => {
  testDb = await createTestDatabase();
});
afterEach(async () => {
  await testDb.destroy();
});

// Without a demoSeed, as production runs it.
const app = (demoSeed?: DemoSeed) =>
  createApp({ db: testDb.db, clock, authSecret: TEST_AUTH_SECRET, logger: testLogger, demoSeed });

async function startDemo(demoSeed?: DemoSeed): Promise<string> {
  const res = await request(app(demoSeed)).post("/api/demo").set("X-Real-IP", freshClientAddress());
  expect(res.status).toBe(201);
  return cookieHeader(res);
}

async function feed(cookie: string, tab: string): Promise<JobCard[]> {
  const res = await request(app()).get(`/api/job-listings?tab=${tab}`).set("Cookie", cookie);
  expect(res.status).toBe(200);
  return res.body.jobListings;
}

describe("the demo visitors get", () => {
  it("shows the real Job Listings with their companies' domains for logos, each with its Match", async () => {
    const cookie = await startDemo();

    const cards = [...(await feed(cookie, "for-you")), ...(await feed(cookie, "not-for-you"))];
    const real = cards.filter((c) => REAL_DEMO_SEED.listings.some((l) => l.id === c.id));
    expect(real).toHaveLength(REAL_DEMO_SEED.listings.length);
    for (const c of real) {
      expect(c.companyDomain, c.title).toMatch(/\.\w+$/);
      expect(c.match, c.title).not.toBeNull();
    }
  });

  it("shows the special cases real scoring rarely gives on Job Listings the sample User added by hand", async () => {
    const cookie = await startDemo();

    const res = await request(app()).get("/api/applications").set("Cookie", cookie);
    const handAdded = (res.body.applications as { jobListing: { id: string; handAdded: boolean } }[])
      .map((a) => a.jobListing)
      .filter((l) => l.handAdded);
    const details = await Promise.all(
      handAdded.map(
        async (l) => (await request(app()).get(`/api/job-listings/${l.id}`).set("Cookie", cookie)).body,
      ),
    );
    const scored = details.flatMap((d) => (d.match ? [d.match] : []));
    const warnings = scored.flatMap((m) => m.warnings);
    expect(warnings).toContain("Check this");
    expect(warnings).toContain("Scored before your Profile changed");
    expect(scored.some((m) => m.isLoose)).toBe(true);
  });

  it("takes sample Job Listings no longer in the seed out of every feed, keeping any an Application holds", async () => {
    const fictionalIds = FICTIONAL_DEMO_SEED.listings.map((l) => l.id);
    const earlier = await startDemo(FICTIONAL_DEMO_SEED);

    const later = await startDemo();

    const left = await testDb.db
      .select({ id: jobListings.id, closedAt: jobListings.closedAt })
      .from(jobListings)
      .where(inArray(jobListings.id, fictionalIds));
    // Only those the earlier Demo Account's Applications hold, and closed.
    expect(left.length).toBeGreaterThan(0);
    expect(left.length).toBeLessThan(fictionalIds.length);
    for (const l of left) expect(l.closedAt).not.toBeNull();
    const shown = (await feed(later, "for-you")).map((c) => c.id);
    expect(shown.filter((id) => fictionalIds.includes(id))).toEqual([]);
    expect((await feed(earlier, "for-you")).some((c) => fictionalIds.includes(c.id))).toBe(false);

    const [one] = await testDb.db
      .select()
      .from(jobListings)
      .where(eq(jobListings.id, REAL_DEMO_SEED.listings[0]!.id));
    expect(one?.closedAt).toBeNull();
  });
});
