import {
  MAX_SAVED_SEARCHES,
  searchCriteria,
  type SavedSearch,
  type SavedSearchInput,
  type SearchCriteria,
} from "@ardua/shared";
import { and, asc, count, eq, gt, ne, sql, type SQL } from "drizzle-orm";
import { DEMO_ROW_LIMITS } from "./applications.ts";
import type { Database, Tx } from "./db/client.ts";
import { savedSearches, users } from "./db/schema.ts";
import { lastFetch } from "./fetching/fetch-records.ts";
import { showNewestOnly } from "./fetching/usajobs-queries.ts";
import { fitsSearch, searchInParts } from "./search.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// Saved Searches. Every function here takes the Viewer and touches only that account's: an id
// that belongs to another account reads as not found.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = typeof savedSearches.$inferSelect;

const own = (viewer: Viewer, id: string) =>
  and(eq(savedSearches.id, id), eq(savedSearches.userId, viewer.userId));

const criteriaOf = (row: Row): SearchCriteria => searchCriteria.parse(row);

const toSavedSearch = (row: Row, found: NewCount, usaJobsNewestOnly: boolean): SavedSearch => ({
  ...criteriaOf(row),
  id: row.id,
  name: row.name,
  ...found,
  usaJobsNewestOnly,
});

// Never for a Demo Account, whose searches don't reach USAJobs.
async function usaJobsNewestOnly(db: Database | Tx, viewer: Viewer, rows: Row[]): Promise<boolean[]> {
  return viewer.kind === "demo" ? rows.map(() => false) : showNewestOnly(db, rows.map(criteriaOf));
}

type NewCount = { newCount: number; tooBroad: boolean };

// How many Job Listings fit each Saved Search and arrived since it was last opened. One the
// viewer added by hand is no news to them. One too broad to count says so (searchInParts).
async function countNew(db: Database, viewer: Viewer, rows: Row[], now: Date): Promise<NewCount[]> {
  if (rows.length === 0) return [];
  const found = await searchInParts(db, rows, (tx, some) => counting(tx, viewer, some, now));
  const counted = "together" in found ? found.together : found.each.map((one) => one?.[0] ?? null);
  return counted.map((newCount) => ({ newCount: newCount ?? 0, tooBroad: newCount === null }));
}

async function counting(tx: Tx, viewer: Viewer, rows: Row[], now: Date): Promise<number[]> {
  const listings = viewerJobListings(tx, viewer);
  const isNew = (row: Row): SQL =>
    and(
      ne(listings.kind, "hand_added"),
      gt(listings.arrivedAt, row.lastViewedAt ?? row.createdAt),
      fitsSearch(listings, viewer, criteriaOf(row), now),
    )!;
  const counts = Object.fromEntries(
    rows.map((row) => [row.id, sql<number>`count(*) filter (where ${isNew(row)})`.mapWith(Number)]),
  );
  const [counted] = await tx.select(counts).from(listings);
  return rows.map((row) => counted![row.id]!);
}

async function withNewCount(db: Database, viewer: Viewer, row: Row, now: Date): Promise<SavedSearch> {
  const [found] = await countNew(db, viewer, [row], now);
  const [newestOnly] = await usaJobsNewestOnly(db, viewer, [row]);
  return toSavedSearch(row, found!, newestOnly!);
}

// The viewer's Saved Searches, oldest first, then by name.
export async function listSavedSearches(
  db: Database,
  viewer: Viewer,
  now: Date,
): Promise<{ savedSearches: SavedSearch[]; lastCheckedAt: Date | null }> {
  const rows = await db
    .select()
    .from(savedSearches)
    .where(eq(savedSearches.userId, viewer.userId))
    .orderBy(asc(savedSearches.createdAt), asc(savedSearches.name));
  const newCounts = await countNew(db, viewer, rows, now);
  const newestOnly = await usaJobsNewestOnly(db, viewer, rows);
  return {
    savedSearches: rows.map((row, i) => toSavedSearch(row, newCounts[i]!, newestOnly[i]!)),
    // A Saved Search looks through every fetch.
    lastCheckedAt: (await lastFetch(db))?.at ?? null,
  };
}

// The criteria of one of the viewer's Saved Searches, or null when it isn't theirs.
export async function savedSearchCriteria(
  db: Database,
  viewer: Viewer,
  id: string,
): Promise<SearchCriteria | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.select().from(savedSearches).where(own(viewer, id));
  return row ? criteriaOf(row) : null;
}

// A Saved Search saved. scoreNow: what's looked for changed, so the newest Job Listings are scored
// without waiting for a batch.
export interface SavedSearchSaved {
  savedSearch: SavedSearch;
  scoreNow: boolean;
}

// Its results count as seen: the User is usually looking at them while saving it.
export async function createSavedSearch(
  db: Database,
  viewer: Viewer,
  input: SavedSearchInput,
  now: Date,
): Promise<SavedSearchSaved | "demo_limit" | "limit"> {
  return db.transaction(async (tx) => {
    // Holds the account's row, so the count stays exact under concurrent requests.
    await tx.select({ id: users.id }).from(users).where(eq(users.id, viewer.userId)).for("update");
    const [existing] = await tx
      .select({ n: count() })
      .from(savedSearches)
      .where(eq(savedSearches.userId, viewer.userId));
    if (viewer.kind === "demo" && existing!.n >= DEMO_ROW_LIMITS.savedSearches) return "demo_limit";
    if (existing!.n >= MAX_SAVED_SEARCHES) return "limit";
    const [row] = await tx
      .insert(savedSearches)
      .values({ ...input, userId: viewer.userId, lastViewedAt: now, createdAt: now })
      .returning();
    const [newestOnly] = await usaJobsNewestOnly(tx, viewer, [row!]);
    return {
      savedSearch: toSavedSearch(row!, { newCount: 0, tooBroad: false }, newestOnly!),
      scoreNow: true,
    };
  });
}

export async function editSavedSearch(
  db: Database,
  viewer: Viewer,
  id: string,
  input: SavedSearchInput,
  now: Date,
): Promise<SavedSearchSaved | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.update(savedSearches).set(input).where(own(viewer, id)).returning();
  return row ? { savedSearch: await withNewCount(db, viewer, row, now), scoreNow: true } : null;
}

// Marks a Saved Search opened, and answers with it as it stood just before: how many Job Listings
// are new since the last visit.
export async function viewSavedSearch(
  db: Database,
  viewer: Viewer,
  id: string,
  now: Date,
): Promise<SavedSearch | null> {
  if (!UUID.test(id)) return null;
  const before = await db.transaction(async (tx) => {
    const [row] = await tx.select().from(savedSearches).where(own(viewer, id)).for("update");
    if (row) await tx.update(savedSearches).set({ lastViewedAt: now }).where(own(viewer, id));
    return row;
  });
  return before ? withNewCount(db, viewer, before, now) : null;
}

export async function deleteSavedSearch(db: Database, viewer: Viewer, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const deleted = await db.delete(savedSearches).where(own(viewer, id)).returning({ id: savedSearches.id });
  return deleted.length > 0;
}
