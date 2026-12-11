import { and, eq, inArray, isNull, lte } from "drizzle-orm";
import type { Database, Tx } from "../db/client.ts";
import { jobListings, jobListingSources } from "../db/schema.ts";
import { isUsOrRemote } from "../locations/parse-location.ts";
import { addListings, closeSources, markSeen, saveEdits, type BoardCounts } from "./save-board.ts";
import type { UsaJob } from "./usajobs.ts";

// Saves Job Listings from USAJobs. Queries find only some of them, so being missing means nothing:
// each closes on its closing date, and opens again if that's put back.

// All of USAJobs is one board, where each agency is a company.
export const USAJOBS_BOARD = { provider: "usajobs", board: "usajobs" } as const;

const companyOf = (job: UsaJob) => ({ ...USAJOBS_BOARD, companyName: job.agency, companyDomain: null });

// One query's results: all of them or none.
export function saveUsaJobs(db: Database, jobs: UsaJob[], now: Date): Promise<Omit<BoardCounts, "closed">> {
  return db.transaction(async (tx) => {
    const kept = [...new Map(jobs.map((j) => [j.listing.externalId, j])).values()].filter((j) =>
      isUsOrRemote(j.listing.location),
    );
    const known = new Map((await knownOf(tx, kept)).map((k) => [k.source.externalId, k]));
    const isOpen = (job: UsaJob) => job.listing.closesAt > now;

    const added = kept.filter((j) => isOpen(j) && !known.has(j.listing.externalId));
    for (const agency of new Set(added.map((j) => j.agency))) {
      const listings = added.filter((j) => j.agency === agency);
      await addListings(
        tx,
        companyOf(listings[0]!),
        listings.map((j) => j.listing),
        now,
      );
    }

    let changed = 0;
    for (const job of kept) {
      const before = known.get(job.listing.externalId);
      if (before && (await saveEdits(tx, companyOf(job), before, job.listing, now))) changed++;
    }
    const listed = kept.filter(isOpen);
    await markSeen(
      tx,
      listed.flatMap((j) => known.get(j.listing.externalId) ?? []),
      now,
    );
    return { found: listed.length, new: added.length, changed };
  });
}

function knownOf(tx: Tx, jobs: UsaJob[]) {
  return tx
    .select({ source: jobListingSources, listing: jobListings })
    .from(jobListingSources)
    .innerJoin(jobListings, eq(jobListings.id, jobListingSources.jobListingId))
    .where(
      and(
        eq(jobListingSources.provider, USAJOBS_BOARD.provider),
        eq(jobListingSources.board, USAJOBS_BOARD.board),
        inArray(
          jobListingSources.externalId,
          jobs.map((j) => j.listing.externalId),
        ),
      ),
    );
}

// Closes those whose closing date has passed. Returns how many.
export function closePastClosingDate(db: Database, now: Date): Promise<number> {
  return db.transaction(async (tx) => {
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
