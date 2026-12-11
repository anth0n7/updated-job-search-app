import type { RemoteProvider } from "@ardua/shared";
import { eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { remoteSources } from "../db/schema.ts";
import { isUsOrRemote } from "../locations/parse-location.ts";
import type { SourceListing } from "./job-source.ts";
import {
  addListings,
  closeSources,
  countMisses,
  knownOnBoard,
  markSeen,
  saveEdits,
  type BoardCounts,
} from "./save-board.ts";

// Saves one fetch of Remotive or RemoteOK, all of it or none of it. They list only their newest Job
// Listings, so one that's missing isn't closed until it's old.

const OPEN_FOR_MS = 30 * 24 * 60 * 60 * 1000;

export function saveRemoteSource(
  db: Database,
  provider: RemoteProvider,
  // Null when the fetch failed: then only those already missing, and now old, are closed.
  fetched: SourceListing[] | null,
  now: Date,
): Promise<BoardCounts> {
  return db.transaction(async (tx) => {
    // Held, so two fetches take turns.
    await tx.select().from(remoteSources).where(eq(remoteSources.provider, provider)).for("update");
    const from = { provider, board: provider, companyName: "", companyDomain: null };
    const known = await knownOnBoard(tx, from);
    const open = known.filter((k) => k.source.closedAt === null);
    const counts = { found: 0, new: 0, changed: 0 };
    let missing = open.filter((k) => k.source.misses > 0);

    if (fetched) {
      const kept = new Map(
        fetched.filter((l) => isUsOrRemote(l.location)).map((listing) => [listing.externalId, listing]),
      );
      const knownIds = new Set(known.map((k) => k.source.externalId));
      const added = [...kept.values()].filter((l) => !knownIds.has(l.externalId));
      await addListings(tx, from, added, now);
      for (const k of known) {
        const listing = kept.get(k.source.externalId);
        if (listing && (await saveEdits(tx, from, k, listing, now))) counts.changed++;
      }
      await markSeen(
        tx,
        known.filter((k) => kept.has(k.source.externalId)),
        now,
      );
      missing = open.filter((k) => !kept.has(k.source.externalId));
      await countMisses(tx, missing, 1);
      await tx.update(remoteSources).set({ lastFetchedAt: now }).where(eq(remoteSources.provider, provider));
      counts.found = kept.size;
      counts.new = added.length;
    }

    const old = missing.filter((k) => now.getTime() - k.listing.postedAt.getTime() >= OPEN_FOR_MS);
    await closeSources(
      tx,
      old.map((k) => k.source),
      now,
    );
    return { ...counts, closed: old.length };
  });
}
