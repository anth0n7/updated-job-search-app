import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fitsSearch } from "./search.ts";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
} from "./testing/index.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// How a search is run, where that matters beyond what it finds: searching by reading every Job
// Listing's description takes seconds, so words are looked up in the index of words. What a search
// finds is tested through the API (packages/api/src/search.int.test.ts).

let testDb: TestDatabase;
let viewer: Viewer;
const clock = createFakeClock(new Date("2026-12-01T12:00:00Z"));

beforeAll(async () => {
  testDb = await createTestDatabase();
  const { userId } = await createUserWithSession(testDb.db, clock);
  viewer = { userId, name: "Test", kind: "real", expiresAt: null, createdAt: clock.now() };
});
afterAll(async () => {
  await testDb.destroy();
});

// Postgres's plan for a search.
async function planFor(keywords: string): Promise<string> {
  const listings = viewerJobListings(testDb.db, viewer);
  const criteria = { keywords, places: [], workModes: [], postedWithinDays: null };
  const query = testDb.db
    .select({ id: listings.id })
    .from(listings)
    .where(fitsSearch(listings, viewer, criteria, clock.now()))
    .toSQL();
  const { rows } = await testDb.db.$client.query(`explain (verbose, costs off) ${query.sql}`, query.params);
  return rows.map((row: { "QUERY PLAN": string }) => row["QUERY PLAN"]).join("\n");
}

describe("a search", () => {
  it.each([
    "engineer",
    "café",
    "CAFÉ",
    "Инженер",
    "東京",
    "naïve",
    "crème brûlée",
    "über, señor",
    "full-stack développeur",
    "day-to-day-on-call",
    "day-to-day-on-call nurse, rn",
    `nurse ${"x".repeat(101)}`,
  ])("looks up %s in the index of words", async (keywords) => {
    expect(await planFor(keywords)).toContain("job_listings_saying");
  });

  it.each(["x".repeat(101), `${"x".repeat(101)}, ${"y".repeat(101)}`])(
    "doesn't read every description for a word over 100 characters (%#)",
    async (keywords) => {
      expect(await planFor(keywords)).not.toContain("~*");
    },
  );
});
