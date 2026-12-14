import {
  createFakeClock,
  createTestDatabase,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import { applications, profiles, resumes, savedSearches } from "@ardua/core/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { TEST_AUTH_SECRET, cookieHeader, userIdFromCookie, testLogger } from "./testing.ts";

let testDb: TestDatabase;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());
const DAY_MS = 24 * 60 * 60 * 1000;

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

describe("Try the demo", () => {
  it("creates a Demo Account that expires 24 hours after creation", async () => {
    const res = await request(app()).post("/api/demo");

    expect(res.status).toBe(201);
    expect(res.body).toEqual({
      resumed: false,
      expiresAt: new Date(clock.now().getTime() + DAY_MS).toISOString(),
    });

    const session = await request(app()).get("/api/session").set("Cookie", cookieHeader(res));
    expect(session.body.viewer).toEqual({
      name: "Sam Rivera",
      kind: "demo",
      expiresAt: res.body.expiresAt,
      hasProfile: true,
    });
  });

  it("gives the Demo Account its own copy of the sample User's data, dated from creation", async () => {
    const res = await request(app()).post("/api/demo");
    const viewer = await userIdFromCookie(testDb.db, cookieHeader(res));

    const [profile] = await testDb.db.select().from(profiles).where(eq(profiles.userId, viewer));
    expect(profile?.targetTitles).toContain("Junior Software Engineer");

    const ownResumes = await testDb.db.select().from(resumes).where(eq(resumes.userId, viewer));
    expect(ownResumes.filter((r) => r.isPrimary)).toHaveLength(1);

    const searches = await testDb.db.select().from(savedSearches).where(eq(savedSearches.userId, viewer));
    expect(searches).toHaveLength(2);

    const apps = await testDb.db.select().from(applications).where(eq(applications.userId, viewer));
    expect(apps.length).toBeGreaterThanOrEqual(8);
    expect(new Set(apps.map((a) => a.stage))).toEqual(
      new Set(["saved", "applied", "interviewing", "offer", "rejected", "withdrawn"]),
    );
    // Relative dates: nothing in the copy is dated after the account was created,
    // and nothing is older than the sample data's oldest offset (60 days).
    const now = clock.now().getTime();
    for (const a of apps) {
      expect(a.updatedAt.getTime()).toBeLessThanOrEqual(now);
      expect(a.createdAt.getTime()).toBeGreaterThan(now - 60 * DAY_MS);
    }
  });

  it("reports no viewer without a session", async () => {
    const res = await request(app()).get("/api/session");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ viewer: null, signInWithGoogle: false });
  });
});
