import { jobListings } from "@ardua/core/schema";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type { JobCard, JobDetails } from "@ardua/shared";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET, testLogger, userIdFromCookie } from "./testing.ts";

// Brightline Health's Junior Software Engineer, a sample Job Listing.
const SAMPLE_LISTING_ID = "5a3b1e00-0000-4000-8000-000000000001";

let testDb: TestDatabase;
const clock = createFakeClock(new Date());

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

async function idOf(cookie: string, title: string, tab = "for-you") {
  const res = await request(app()).get(`/api/job-listings?tab=${tab}`).set("Cookie", cookie);
  return (res.body.jobListings as JobCard[]).find((c) => c.title === title)!.id;
}

async function details(cookie: string, id: string) {
  const res = await request(app()).get(`/api/job-listings/${id}`).set("Cookie", cookie);
  expect(res.status).toBe(200);
  return res.body as JobDetails;
}

describe("GET /api/job-listings/:id", () => {
  it("explains a Match: label, summary, counts, and every requirement with both quotes", async () => {
    const cookie = await startDemo(app());

    const job = await details(cookie, await idOf(cookie, "Junior Software Engineer"));

    expect(job).toMatchObject({
      title: "Junior Software Engineer",
      companyName: "Brightline Health",
      salaryText: "$78k – $92k",
      applicationStage: "applied",
      match: {
        label: "strong",
        isLoose: false,
        summary: "A target role where you meet every must-have but one, which you partly meet.",
        warnings: [],
      },
    });
    expect(job.description).toContain("Join the patient scheduling team");
    const first = job.match!.requirements[0]!;
    expect(first).toEqual({
      kind: expect.any(String),
      mustHave: true,
      countsTowardLabel: true,
      verdict: expect.any(String),
      verified: true,
      listingQuote: expect.any(String),
      evidenceQuote: expect.any(String),
      evidenceSource: "resume",
    });
    expect(job.description).toContain(first.listingQuote);
  });

  it("marks Profile evidence, unverified quotes, soft traits, Check location and Check this", async () => {
    const cookie = await startDemo(app());

    const { match } = await details(cookie, await idOf(cookie, "Software Developer"));

    expect(match!.warnings).toEqual(["Check location", "Check this"]);
    expect(match!.locationQuote).toBe("You must be in our Dayton office three days a week.");
    const rows = match!.requirements;
    expect(rows.some((r) => r.evidenceSource === "profile")).toBe(true);
    // Couldn't verify: counted as unknown, whatever the AI said.
    const unverified = rows.find((r) => !r.verified)!;
    expect(unverified.verdict).toBe("unknown");
    const soft = rows.find((r) => r.kind === "soft")!;
    expect(soft.countsTowardLabel).toBe(false);
    // Counts cover only requirements that count toward the label.
    expect(match!.counts).toEqual({ met: 3, partial: 2, notMet: 0, unknown: 1 });
  });

  it("gives a Probably not for you Match its conflict quote", async () => {
    const cookie = await startDemo(app());

    const { match } = await details(cookie, await idOf(cookie, "Frontend Engineer", "not-for-you"));

    expect(match!.conflictQuote).toBe("Remote, but you must live in British Columbia, Canada.");
  });

  it("needs a signed-in account", async () => {
    const res = await request(app()).get(`/api/job-listings/${SAMPLE_LISTING_ID}`);

    expect(res.status).toBe(401);
  });

  it("answers 404 for a Job Listing the account may not see, or an id that isn't one", async () => {
    const cookie = await startDemo(app());
    const otherDemo = await userIdFromCookie(testDb.db, await startDemo(app()));
    const [theirs] = await testDb.db
      .select({ id: jobListings.id })
      .from(jobListings)
      .where(eq(jobListings.ownerUserId, otherDemo))
      .limit(1);

    for (const id of [theirs!.id, "00000000-0000-4000-8000-000000000000", "not-a-uuid"]) {
      const res = await request(app()).get(`/api/job-listings/${id}`).set("Cookie", cookie);
      expect(res.status, id).toBe(404);
    }
  });

  it("never shows a sample Job Listing to a real User", async () => {
    const real = await createUserWithSession(testDb.db, clock);

    const res = await request(app())
      .get(`/api/job-listings/${SAMPLE_LISTING_ID}`)
      .set("Cookie", sessionCookieFor(real.sessionToken));

    expect(res.status).toBe(404);
  });
});
