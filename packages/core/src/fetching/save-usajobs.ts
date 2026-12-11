import { and, eq, isNull, lte } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { jobListingSources } from "../db/schema.ts";
import { closeSources, takeTurnsSaving } from "./closing.ts";
import {
  addListings,
  knownOnBoard,
  markSeen,
  saveEdits,
  usOrRemote,
  type BoardCounts,
} from "./save-board.ts";
import type { UsaJob } from "./usajobs.ts";

// Saves Job Listings from USAJobs. Queries find only some of them, so being missing means nothing:
// each closes on its closing date, and opens again if that's put back.

// All of USAJobs is one board, where each agency is a company.
export const USAJOBS_BOARD = { provider: "usajobs", board: "usajobs" } as const;

const FROM = { ...USAJOBS_BOARD, companyName: "", companyDomain: null };

// One query's results: all of them or none.
export function saveUsaJobs(db: Database, jobs: UsaJob[], now: Date): Promise<Omit<BoardCounts, "closed">> {
  return db.transaction(async (tx) => {
    await takeTurnsSaving(tx);
    const kept = usOrRemote(jobs.map(({ agency, listing }) => ({ ...listing, companyName: agency })));
    const ids = kept.map((l) => l.externalId);
    let known = await knownOnBoard(tx, USAJOBS_BOARD, ids);

    const listed = kept.filter((l) => l.closesAt > now);
    const added = await addListings(tx, FROM, known, listed, now);
    if (added.joinedExisting) known = await knownOnBoard(tx, USAJOBS_BOARD, ids);
    const changed = await saveEdits(tx, FROM, known, kept, now);

    const seen = new Set(listed.map((l) => l.externalId));
    await markSeen(
      tx,
      known.filter((k) => seen.has(k.source.externalId)),
      now,
    );
    return { found: listed.length, new: added.newListings, changed };
  });
}

// Closes those whose closing date has passed. Returns how many.
export function closePastClosingDate(db: Database, now: Date): Promise<number> {
  return db.transaction(async (tx) => {
    await takeTurnsSaving(tx);
    const past = await tx
      .select({ id: jobListingSources.id, jobListingId: jobListingSources.jobListingId })
      .from(jobListingSources)
      .where(
        and(
          eq(jobListingSources.provider, USAJOBS_BOARD.provider),
          isNull(jobListingSources.closedAt),
          lte(jobListingSources.closesAt, now),
        ),
      );
    await closeSources(tx, past, now);
    return past.length;
  });
}
