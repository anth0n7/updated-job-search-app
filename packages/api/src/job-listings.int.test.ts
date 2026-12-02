import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
} from "@ardua/core/testing";
import { jobListings, sessions } from "@ardua/core/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";

let testDb: TestDatabase;
const clock = createFakeClock(new Date("2026-12-01T12:00:00Z"));

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

describe("GET /api/job-listings", () => {
  it("returns an empty list when the database holds no Job Listings", async () => {
    const app = createApp({ db: testDb.db, clock });

    const res = await request(app).get("/api/job-listings");

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ jobListings: [] });
  });

  it("returns stored Job Listings newest first", async () => {
    await testDb.db.insert(jobListings).values([
      { title: "Junior Developer", companyName: "Acme", createdAt: new Date("2026-11-01T00:00:00Z") },
      { title: "Support Engineer", companyName: "Globex", createdAt: new Date("2026-11-20T00:00:00Z") },
    ]);
    const app = createApp({ db: testDb.db, clock });

    const res = await request(app).get("/api/job-listings");

    expect(res.status).toBe(200);
    expect(res.body.jobListings.map((j: { title: string }) => j.title)).toEqual([
      "Support Engineer",
      "Junior Developer",
    ]);
    expect(res.body.jobListings[0]).toMatchObject({
      companyName: "Globex",
      createdAt: "2026-11-20T00:00:00.000Z",
    });
    await testDb.db.delete(jobListings);
  });

  it("rejects an unknown tab with 400", async () => {
    const app = createApp({ db: testDb.db, clock });

    const res = await request(app).get("/api/job-listings?tab=everything");

    expect(res.status).toBe(400);
  });
});

describe("test harness", () => {
  it("creates a User with a 30-day session dated by the fake clock", async () => {
    const account = await createUserWithSession(testDb.db, clock);

    const [session] = await testDb.db.select().from(sessions).where(eq(sessions.token, account.sessionToken));
    expect(session?.userId).toBe(account.userId);
    expect(session?.expiresAt.toISOString()).toBe("2026-12-31T12:00:00.000Z");
  });
});
