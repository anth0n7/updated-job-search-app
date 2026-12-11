import { createHash, randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { MAX_BOARD_LISTINGS, type Provider } from "@ardua/shared";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import type { Database, Tx } from "../db/client.ts";
import { jobListings, jobListingSources, watchedCompanies } from "../db/schema.ts";
import { isUsOrRemote, type Place } from "../locations/parse-location.ts";
import { closeSources, takeTurnsSaving } from "./closing.ts";
import { findDuplicates, speaksForListing } from "./duplicates.ts";
import type { BoardFetch, SourceListing } from "./job-source.ts";

// Saves one fetch of a Watched Company's board, all of it or none of it: new Job Listings, edits,
// ones that came back, and ones that are gone.

export type WatchedCompany = typeof watchedCompanies.$inferSelect;

// A board Job Listings are fetched from, and whose they are, unless a Job Listing itself says.
export type BoardOf = Pick<WatchedCompany, "companyName" | "companyDomain"> & Board;
type Board = { provider: Provider; board: string };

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
    await takeTurnsSaving(tx);
    // Held, so two fetches of one board take turns.
    const [company] = await tx
      .select()
      .from(watchedCompanies)
      .where(eq(watchedCompanies.id, companyId))
      .for("update");
    // A board that hasn't changed still counts as a fetch: it lists what it listed last time.
    const unchanged = fetched === "not_modified";
    let known = unchanged ? [] : await knownOnBoard(tx, company!);
    const open: OnBoard[] = unchanged
      ? await openOnBoard(tx, company!)
      : known.filter((k) => k.source.closedAt === null);
    const isEmpty = unchanged ? company!.emptySince !== null : fetched.listings.length === 0;
    const eligible = unchanged ? [] : usOrRemote(fetched.listings);
    const newest = eligible.slice(0, MAX_BOARD_LISTINGS);
    const emptySince = isEmpty ? (company!.emptySince ?? now) : null;
    await tx
      .update(watchedCompanies)
      .set({
        lastFetchedAt: now,
        emptySince,
        notFoundSince: null,
        ...(unchanged ? {} : { etag: fetched.etag, cutOff: eligible.length > MAX_BOARD_LISTINGS }),
      })
      .where(eq(watchedCompanies.id, companyId));

    let seen: Set<string>;
    const counts = { new: 0, changed: 0 };
    if (unchanged) {
      const listed = isEmpty ? [] : open.filter((k) => k.source.misses === 0);
      seen = new Set(listed.map((k) => k.source.externalId));
    } else {
      seen = new Set(newest.map((l) => l.externalId));
      const added = await addListings(tx, company!, known, newest, now);
      counts.new = added.newListings;
      // Existing Job Listings found in one more place may show what it says from now on.
      if (added.joinedExisting) known = await knownOnBoard(tx, company!);
      counts.changed = await saveEdits(tx, company!, known, newest, now);
    }

    const listed = (unchanged ? open : known).filter((k) => seen.has(k.source.externalId));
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
type OnBoard = Awaited<ReturnType<typeof openOnBoard>>[number];

// The open ones on this board, with only what says they're still there.
function openOnBoard(tx: Tx, { provider, board }: Board) {
  const { id, jobListingId, externalId, misses } = jobListingSources;
  return tx
    .select({
      source: { id, jobListingId, externalId, misses },
      listing: { id: jobListings.id, closedAt: jobListings.closedAt },
    })
    .from(jobListingSources)
    .innerJoin(jobListings, eq(jobListings.id, jobListingId))
    .where(
      and(
        eq(jobListingSources.provider, provider),
        eq(jobListingSources.board, board),
        isNull(jobListingSources.closedAt),
      ),
    );
}

// Every Job Listing ever found on this board, open or closed; or of those, the ones with these ids there.
// Not their descriptions: they're most of the database, and reading them all every fetch would use up
// what Neon lets us read in a month.
export function knownOnBoard(tx: Tx, { provider, board }: Board, externalIds?: string[]) {
  return tx
    .select({
      source: {
        id: jobListingSources.id,
        jobListingId: jobListingSources.jobListingId,
        externalId: jobListingSources.externalId,
        url: jobListingSources.url,
        misses: jobListingSources.misses,
        closedAt: jobListingSources.closedAt,
        closesAt: jobListingSources.closesAt,
      },
      listing: {
        id: jobListings.id,
        title: jobListings.title,
        companyName: jobListings.companyName,
        companyDomain: jobListings.companyDomain,
        locationText: jobListings.locationText,
        places: jobListings.places,
        workMode: jobListings.workMode,
        salaryText: jobListings.salaryText,
        descriptionHash: jobListings.descriptionHash,
        postedAt: jobListings.postedAt,
        closedAt: jobListings.closedAt,
      },
      speaksForIt: speaksForListing(tx),
    })
    .from(jobListingSources)
    .innerJoin(jobListings, eq(jobListings.id, jobListingSources.jobListingId))
    .where(
      and(
        eq(jobListingSources.provider, provider),
        eq(jobListingSources.board, board),
        externalIds && inArray(jobListingSources.externalId, externalIds),
      ),
    );
}

// The ones the app keeps, newest first.
export function usOrRemote<T extends SourceListing>(listings: T[]): T[] {
  const once = new Map(listings.filter((l) => isUsOrRemote(l.location)).map((l) => [l.externalId, l]));
  return [...once.values()].sort((a, b) => b.postedAt.getTime() - a.postedAt.getTime());
}

// The columns a Job Source sets, and resets when it edits a Job Listing.
function columnsOf(company: BoardOf, listings: SourceListing[]) {
  const listing = asOne(listings);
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

// One job a board lists once per city, as one Job Listing in all of them.
function asOne(listings: SourceListing[]): SourceListing {
  // In an order that's the same every fetch, so the Job Listing only changes when the board does.
  const [first, ...rest] = [...listings].sort((a, b) => (a.externalId < b.externalId ? -1 : 1));
  if (rest.length === 0) return first!;
  const places: Place[] = [];
  for (const place of listings.flatMap((l) => l.location.places)) {
    if (!places.some((p) => isDeepStrictEqual(p, place))) places.push(place);
  }
  const all = [first!, ...rest];
  const texts = new Set(all.flatMap((l) => l.locationText ?? []));
  const workModes = new Set(all.map((l) => l.location.workMode));
  return {
    ...first!,
    locationText: [...texts].join("; ") || null,
    location: { places, workMode: workModes.size === 1 ? first!.location.workMode : null },
  };
}

// Adds the board's listings that it hasn't had before. Each becomes a new Job Listing, or one more
// place an existing one was found: one this board lists for another city, or a duplicate from
// another Job Source.
export async function addListings(
  tx: Tx,
  company: BoardOf,
  known: Known[],
  kept: SourceListing[],
  now: Date,
): Promise<{ newListings: number; joinedExisting: boolean }> {
  const knownIds = new Map(known.map((k) => [k.source.externalId, k.listing.id]));
  const added = kept.filter((l) => !knownIds.has(l.externalId));

  // The Job Listing each job listed per city already has.
  const groups = new Map<string, string>();
  for (const { externalId, groupId } of kept) {
    const jobListingId = knownIds.get(externalId);
    if (groupId && jobListingId && !groups.has(groupId)) groups.set(groupId, jobListingId);
  }
  const jobs = new Map<string, SourceListing[]>();
  for (const listing of added) {
    const job = listing.groupId ?? `one ${listing.externalId}`;
    jobs.set(job, [...(jobs.get(job) ?? []), listing]);
  }
  const unplaced = [...jobs].filter(([job]) => !groups.has(job));
  const finds = unplaced.map(([, listings]) => ({ companyName: company.companyName, ...asOne(listings) }));
  const duplicates = await findDuplicates(tx, company, finds);
  const newJobs = [];
  for (const [i, [job, listings]] of unplaced.entries()) {
    const duplicate = duplicates.get(finds[i]!);
    const id = duplicate ?? randomUUID();
    groups.set(job, id);
    if (!duplicate) newJobs.push({ id, listings, postedAt: finds[i]!.postedAt });
  }

  for (const batch of batches(newJobs)) {
    await tx.insert(jobListings).values(
      batch.map(({ id, listings, postedAt }) => ({
        id,
        kind: "fetched" as const,
        ...columnsOf(company, listings),
        postedAt,
        createdAt: now,
      })),
    );
  }
  for (const batch of batches(added)) {
    await tx.insert(jobListingSources).values(
      batch.map((listing) => ({
        jobListingId: groups.get(listing.groupId ?? `one ${listing.externalId}`)!,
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
  const inNewJobs = newJobs.reduce((n, job) => n + job.listings.length, 0);
  return { newListings: newJobs.length, joinedExisting: added.length > inNewJobs };
}

// Saves what the board changed about the Job Listings we have; returns how many it changed.
export async function saveEdits(
  tx: Tx,
  company: BoardOf,
  known: Known[],
  kept: SourceListing[],
  now: Date,
): Promise<number> {
  const listed = new Map(kept.map((l) => [l.externalId, l]));
  const onBoard = new Map<string, { known: Known; listings: SourceListing[] }>();
  const changed = new Set<string>();
  for (const k of known) {
    const listing = listed.get(k.source.externalId);
    if (!listing) continue;
    const same = onBoard.get(k.listing.id);
    if (same) same.listings.push(listing);
    if (!same || k.speaksForIt) {
      onBoard.set(k.listing.id, { known: k, listings: same?.listings ?? [listing] });
    }
    const onSource = { url: listing.url, closesAt: listing.closesAt ?? null };
    if (k.source.url !== onSource.url || k.source.closesAt?.getTime() !== onSource.closesAt?.getTime()) {
      await tx.update(jobListingSources).set(onSource).where(eq(jobListingSources.id, k.source.id));
      changed.add(k.listing.id);
    }
  }

  for (const { known: k, listings } of onBoard.values()) {
    if (!k.speaksForIt) continue;
    const before = k.listing;
    const after = columnsOf(company, listings);
    const { description, ...columns } = after;
    const redescribed = before.descriptionHash !== hashOf(description);
    const keys = Object.keys(columns) as (keyof typeof columns)[];
    if (!redescribed && keys.every((key) => isDeepStrictEqual(before[key], columns[key]))) continue;
    // Only a change of wording makes a Match out of date.
    const reworded =
      before.title !== after.title || before.locationText !== after.locationText || redescribed;
    await tx
      .update(jobListings)
      .set({ ...after, ...(reworded ? { wordingChangedAt: now } : {}) })
      .where(eq(jobListings.id, before.id));
    changed.add(before.id);
  }
  return changed.size;
}

// As the database makes a Job Listing's descriptionHash.
const hashOf = (description: string | null) =>
  description === null ? null : createHash("md5").update(description).digest("hex");

// Listed on the board now: open, whatever it was before.
export async function markSeen(tx: Tx, listed: OnBoard[], now: Date) {
  for (const batch of batches(listed)) {
    await tx
      .update(jobListingSources)
      .set({ lastSeenAt: now, misses: 0, closedAt: null })
      .where(inArray(jobListingSources.id, idsOf(batch)));
    const reopened = batch.flatMap((k) => (k.listing.closedAt ? [k.listing.id] : []));
    if (reopened.length === 0) continue;
    await tx.update(jobListings).set({ closedAt: null }).where(inArray(jobListings.id, reopened));
  }
}

// Open Job Listings the board no longer lists. Returns how many closed.
async function recordMissing(tx: Tx, missing: OnBoard[], misses: number, now: Date): Promise<number> {
  await countMisses(tx, missing, misses);
  const closing = missing.filter((k) => k.source.misses + misses >= MISSES_TO_CLOSE);
  for (const batch of batches(closing)) {
    await closeSources(
      tx,
      batch.map((k) => k.source),
      now,
    );
  }
  return closing.length;
}

export async function countMisses(tx: Tx, missing: OnBoard[], misses: number) {
  for (const batch of batches(missing)) {
    await tx
      .update(jobListingSources)
      .set({ misses: sql`${jobListingSources.misses} + ${misses}` })
      .where(inArray(jobListingSources.id, idsOf(batch)));
  }
}

const idsOf = (listed: OnBoard[]) => listed.map((k) => k.source.id);

function batches<T>(items: T[]): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < items.length; i += BATCH) out.push(items.slice(i, i + BATCH));
  return out;
}
