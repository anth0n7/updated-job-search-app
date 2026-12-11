import type { Provider } from "@ardua/shared";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { and, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import type { Database, Tx } from "../db/client.ts";
import { jobListings, jobListingSources, watchedCompanies } from "../db/schema.ts";
import { isUsOrRemote } from "../locations/parse-location.ts";
import type { BoardFetch, SourceListing } from "./job-source.ts";

// Saves one fetch of a Watched Company's board, all of it or none of it: new Job Listings, edits,
// ones that came back, and ones that are gone.

export type WatchedCompany = typeof watchedCompanies.$inferSelect;

// The board a Job Listing is on, and whose it is, unless the Job Listing itself says.
type BoardOf = Pick<WatchedCompany, "companyName" | "companyDomain"> & { provider: Provider; board: string };

export interface BoardCounts {
  found: number;
  new: number;
  changed: number;
  closed: number;
}

// A Job Listing closes once it's missing from this many successful fetches in a row.
const MISSES_TO_CLOSE = 2;
// But a board this big that suddenly lists nothing is more likely broken: it's given this long.
const BIG_BOARD = 10;
const EMPTY_BOARD_WAIT_MS = 3 * 24 * 60 * 60 * 1000;
// Rows written in one statement.
const BATCH = 200;

export function saveBoard(
  db: Database,
  companyId: string,
  fetched: BoardFetch,
  now: Date,
): Promise<BoardCounts> {
  return db.transaction(async (tx) => {
    // Held, so two fetches of one board take turns.
    const [company] = await tx
      .select()
      .from(watchedCompanies)
      .where(eq(watchedCompanies.id, companyId))
      .for("update");
    const known = await knownOnBoard(tx, company!);
    const open = known.filter((k) => k.source.closedAt === null);

    // A board that hasn't changed still counts as a fetch: it lists what it listed last time.
    const unchanged = fetched === "not_modified";
    const isEmpty = unchanged ? company!.emptySince !== null : fetched.listings.length === 0;
    const emptySince = isEmpty ? (company!.emptySince ?? now) : null;
    await tx
      .update(watchedCompanies)
      .set({
        lastFetchedAt: now,
        emptySince,
        notFoundSince: null,
        ...(unchanged ? {} : { etag: fetched.etag }),
      })
      .where(eq(watchedCompanies.id, companyId));

    let seen: Set<string>;
    const counts = { new: 0, changed: 0 };
    if (unchanged) {
      const listed = isEmpty ? [] : open.filter((k) => k.source.misses === 0);
      seen = new Set(listed.map((k) => k.source.externalId));
    } else {
      const kept = new Map(
        fetched.listings.filter((l) => isUsOrRemote(l.location)).map((l) => [l.externalId, l]),
      );
      seen = new Set(kept.keys());
      const knownIds = new Map(known.map((k) => [k.source.externalId, k]));
      const added = [...kept.values()].filter((l) => !knownIds.has(l.externalId));
      await addListings(tx, company!, added, now);
      counts.new = added.length;
      for (const [id, listing] of kept) {
        const before = knownIds.get(id);
        if (before && (await saveEdits(tx, company!, before, listing, now))) counts.changed++;
      }
    }

    const listed = known.filter((k) => seen.has(k.source.externalId));
    await markSeen(tx, listed, now);

    const missing = open.filter((k) => !seen.has(k.source.externalId));
    let closed = 0;
    if (emptySince && open.length >= BIG_BOARD) {
      const waited = now.getTime() - emptySince.getTime();
      if (waited >= EMPTY_BOARD_WAIT_MS) closed = await recordMissing(tx, missing, MISSES_TO_CLOSE, now);
    } else {
      closed = await recordMissing(tx, missing, 1, now);
    }
    return { found: seen.size, ...counts, closed };
  });
}

export type Known = Awaited<ReturnType<typeof knownOnBoard>>[number];

// Every Job Listing ever found on this board, open or closed.
export function knownOnBoard(tx: Tx, company: Pick<BoardOf, "provider" | "board">) {
  return tx
    .select({ source: jobListingSources, listing: jobListings })
    .from(jobListingSources)
    .innerJoin(jobListings, eq(jobListings.id, jobListingSources.jobListingId))
    .where(and(eq(jobListingSources.provider, company.provider), eq(jobListingSources.board, company.board)));
}

// The columns a Job Source sets, and resets when it edits a Job Listing.
function columnsOf(company: BoardOf, listing: SourceListing) {
  return {
    title: listing.title,
    companyName: listing.companyName ?? company.companyName,
    companyDomain: company.companyDomain,
    locationText: listing.locationText,
    places: listing.location.places,
    workMode: listing.location.workMode,
    salaryText: listing.salaryText,
    description: listing.description,
  };
}

export async function addListings(tx: Tx, company: BoardOf, listings: SourceListing[], now: Date) {
  const rows = listings.map((listing) => ({ id: randomUUID(), listing }));
  for (const batch of batches(rows)) {
    await tx.insert(jobListings).values(
      batch.map(({ id, listing }) => ({
        id,
        kind: "fetched" as const,
        ...columnsOf(company, listing),
        postedAt: listing.postedAt,
        createdAt: now,
      })),
    );
    await tx.insert(jobListingSources).values(
      batch.map(({ id, listing }) => ({
        jobListingId: id,
        provider: company.provider,
        board: company.board,
        externalId: listing.externalId,
        url: listing.url,
        closesAt: listing.closesAt,
        firstSeenAt: now,
        lastSeenAt: now,
      })),
    );
  }
}

// Saves what the board changed about a Job Listing we have; returns whether it changed anything.
export async function saveEdits(
  tx: Tx,
  company: BoardOf,
  { source, listing: before }: Known,
  listing: SourceListing,
  now: Date,
): Promise<boolean> {
  const after = columnsOf(company, listing);
  const onSource = { url: listing.url, closesAt: listing.closesAt ?? null };
  const sourceChanged =
    source.url !== onSource.url || source.closesAt?.getTime() !== onSource.closesAt?.getTime();
  if (sourceChanged) {
    await tx.update(jobListingSources).set(onSource).where(eq(jobListingSources.id, source.id));
  }
  const keys = Object.keys(after) as (keyof typeof after)[];
  if (keys.every((key) => isDeepStrictEqual(before[key], after[key]))) return sourceChanged;
  // Only a change of wording makes a Match out of date.
  const reworded =
    before.title !== after.title ||
    before.locationText !== after.locationText ||
    before.description !== after.description;
  await tx
    .update(jobListings)
    .set({ ...after, ...(reworded ? { wordingChangedAt: now } : {}) })
    .where(eq(jobListings.id, before.id));
  return true;
}

// Listed on the board now: open, whatever it was before.
export async function markSeen(tx: Tx, listed: Known[], now: Date) {
  for (const batch of batches(listed)) {
    await tx
      .update(jobListingSources)
      .set({ lastSeenAt: now, misses: 0, closedAt: null })
      .where(inArray(jobListingSources.id, idsOf(batch)));
    const reopened = batch.flatMap((k) => (k.listing.closedAt ? [k.listing.id] : []));
    await tx.update(jobListings).set({ closedAt: null }).where(inArray(jobListings.id, reopened));
  }
}

// Open Job Listings the board no longer lists. Returns how many closed.
async function recordMissing(tx: Tx, missing: Known[], misses: number, now: Date): Promise<number> {
  await countMisses(tx, missing, misses);
  const closing = missing.filter((k) => k.source.misses + misses >= MISSES_TO_CLOSE);
  await closeSources(
    tx,
    closing.map((k) => k.source),
    now,
  );
  return closing.length;
}

export async function countMisses(tx: Tx, missing: Known[], misses: number) {
  for (const batch of batches(missing)) {
    await tx
      .update(jobListingSources)
      .set({ misses: sql`${jobListingSources.misses} + ${misses}` })
      .where(inArray(jobListingSources.id, idsOf(batch)));
  }
}

// No longer listed where they were found, so closed unless they're open somewhere else.
export async function closeSources(tx: Tx, sources: { id: string; jobListingId: string }[], now: Date) {
  for (const batch of batches(sources)) {
    await tx
      .update(jobListingSources)
      .set({ closedAt: now })
      .where(
        inArray(
          jobListingSources.id,
          batch.map((s) => s.id),
        ),
      );
    // It's open while any place it was found still lists it.
    const stillOpen = tx
      .select({ id: jobListingSources.id })
      .from(jobListingSources)
      .where(and(eq(jobListingSources.jobListingId, jobListings.id), isNull(jobListingSources.closedAt)));
    await tx
      .update(jobListings)
      .set({ closedAt: now })
      .where(
        and(
          inArray(
            jobListings.id,
            batch.map((s) => s.jobListingId),
          ),
          notExists(stillOpen),
        ),
      );
  }
}

const idsOf = (known: Known[]) => known.map((k) => k.source.id);

function batches<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += BATCH) out.push(items.slice(i, i + BATCH));
  return out;
}
