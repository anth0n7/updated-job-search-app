import { and, eq, inArray, isNull, notExists, sql } from "drizzle-orm";
import type { Tx } from "../db/client.ts";
import { jobListings, jobListingSources } from "../db/schema.ts";

// Closes these sources, and each Job Listing with no source left open: it's open while any place it
// was found still lists it.
export async function closeSources(
  tx: Tx,
  sources: { id: string; jobListingId: string }[],
  now: Date,
): Promise<void> {
  if (sources.length === 0) return;
  await tx
    .update(jobListingSources)
    .set({ closedAt: now })
    .where(
      inArray(
        jobListingSources.id,
        sources.map((s) => s.id),
      ),
    );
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
          sources.map((s) => s.jobListingId),
        ),
        notExists(stillOpen),
      ),
    );
}

// Saves from different Job Sources take turns until their transactions end. They share Job Listings,
// so two at once could each miss the other's copy of a job, or wait on each other forever.
export async function takeTurnsSaving(tx: Tx): Promise<void> {
  await tx.execute(sql`select pg_advisory_xact_lock(hashtext('save Job Listings'))`);
}
