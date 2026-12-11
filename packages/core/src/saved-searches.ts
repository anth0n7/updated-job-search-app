import { searchCriteria, type SavedSearch, type SavedSearchInput, type SearchCriteria } from "@ardua/shared";
import { and, asc, count, desc, eq, gt, ne, sql, type SQL } from "drizzle-orm";
import { DEMO_ROW_LIMITS } from "./applications.ts";
import type { Database, Tx } from "./db/client.ts";
import { savedSearches, users } from "./db/schema.ts";
import { fitsSearch } from "./search.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// Saved Searches. Every function here takes the Viewer and touches only that account's: an id
// that belongs to another account reads as not found.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type Row = typeof savedSearches.$inferSelect;

const own = (viewer: Viewer, id: string) =>
  and(eq(savedSearches.id, id), eq(savedSearches.userId, viewer.userId));

const criteriaOf = (row: Row): SearchCriteria => searchCriteria.parse(row);

const toSavedSearch = (row: Row, newCount: number): SavedSearch => ({
  ...criteriaOf(row),
  id: row.id,
  name: row.name,
  newCount,
});

// How many Job Listings fit each Saved Search and arrived since it was last opened. One the
// viewer added by hand is no news to them.
async function countNew(db: Database | Tx, viewer: Viewer, rows: Row[], now: Date): Promise<number[]> {
  if (rows.length === 0) return [];
  const listings = viewerJobListings(db, viewer);
  const isNew = (row: Row): SQL =>
    and(
      ne(listings.kind, "hand_added"),
      gt(listings.arrivedAt, row.lastViewedAt ?? row.createdAt),
      fitsSearch(listings, criteriaOf(row), now),
    )!;
  const counts = Object.fromEntries(
    rows.map((row) => [row.id, sql<number>`count(*) filter (where ${isNew(row)})`.mapWith(Number)]),
  );
  const [counted] = await db.select(counts).from(listings);
  return rows.map((row) => counted![row.id]!);
}

async function withNewCount(db: Database | Tx, viewer: Viewer, row: Row, now: Date): Promise<SavedSearch> {
  const [newCount] = await countNew(db, viewer, [row], now);
  return toSavedSearch(row, newCount!);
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
  return {
    savedSearches: rows.map((row, i) => toSavedSearch(row, newCounts[i]!)),
    lastCheckedAt: await lastCheckedAt(db, viewer),
  };
}

// A Saved Search looks through every fetch. Fetches aren't recorded yet (#23), so this is when
// the latest fetched Job Listing arrived.
async function lastCheckedAt(db: Database, viewer: Viewer): Promise<Date | null> {
  const listings = viewerJobListings(db, viewer, { includeHidden: true });
  const [latest] = await db
    .select({ at: listings.arrivedAt })
    .from(listings)
    .where(eq(listings.kind, "fetched"))
    .orderBy(desc(listings.arrivedAt))
    .limit(1);
  return latest?.at ?? null;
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

// Its results count as seen: the User is usually looking at them while saving it.
export async function createSavedSearch(
  db: Database,
  viewer: Viewer,
  input: SavedSearchInput,
  now: Date,
): Promise<SavedSearch | "limit"> {
  return db.transaction(async (tx) => {
    if (viewer.kind === "demo") {
      // Holds the account's row, so the count stays exact under concurrent requests.
      await tx.select({ id: users.id }).from(users).where(eq(users.id, viewer.userId)).for("update");
      const [existing] = await tx
        .select({ n: count() })
        .from(savedSearches)
        .where(eq(savedSearches.userId, viewer.userId));
      if (existing!.n >= DEMO_ROW_LIMITS.savedSearches) return "limit";
    }
    const [row] = await tx
      .insert(savedSearches)
      .values({ ...input, userId: viewer.userId, lastViewedAt: now, createdAt: now })
      .returning();
    return toSavedSearch(row!, 0);
  });
}

export async function editSavedSearch(
  db: Database,
  viewer: Viewer,
  id: string,
  input: SavedSearchInput,
  now: Date,
): Promise<SavedSearch | null> {
  if (!UUID.test(id)) return null;
  const [row] = await db.update(savedSearches).set(input).where(own(viewer, id)).returning();
  return row ? withNewCount(db, viewer, row, now) : null;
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
  return db.transaction(async (tx) => {
    const [row] = await tx.select().from(savedSearches).where(own(viewer, id)).for("update");
    if (!row) return null;
    await tx.update(savedSearches).set({ lastViewedAt: now }).where(own(viewer, id));
    return withNewCount(tx, viewer, row, now);
  });
}

export async function deleteSavedSearch(db: Database, viewer: Viewer, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const deleted = await db.delete(savedSearches).where(own(viewer, id)).returning({ id: savedSearches.id });
  return deleted.length > 0;
}
