import type { RemoteProvider } from "@ardua/shared";
import { eq } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { remoteSources } from "../db/schema.ts";
import { closeSources, takeTurnsSaving } from "./closing.ts";
import type { SourceListing } from "./job-source.ts";
import {
  addListings,
  countMisses,
  knownOnBoard,
  markSeen,
  saveEdits,
  usOrRemote,
  type BoardCounts,
  type Known,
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
    await takeTurnsSaving(tx);
    const from = { provider, board: provider, companyName: "", companyDomain: null };
    let known = await knownOnBoard(tx, from);
    const open = known.filter((k) => k.source.closedAt === null);
    const counts = { found: 0, new: 0, changed: 0 };
    let missing = open.filter((k) => k.source.misses > 0);

    if (fetched) {
      const kept = usOrRemote(fetched);
      const added = await addListings(tx, from, known, kept, now);
      if (added.joinedExisting) known = await knownOnBoard(tx, from);
      counts.changed = await saveEdits(tx, from, known, kept, now);
      const seen = new Set(kept.map((l) => l.externalId));
      const isSeen = (k: Known) => seen.has(k.source.externalId);
      await markSeen(tx, known.filter(isSeen), now);
      missing = open.filter((k) => !isSeen(k));
      await countMisses(tx, missing, 1);
      await tx.update(remoteSources).set({ lastFetchedAt: now }).where(eq(remoteSources.provider, provider));
      counts.found = kept.length;
      counts.new = added.newListings;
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
