import { MIN_FULL_DESCRIPTION_LENGTH } from "@ardua/shared";
import { and, eq, or, sql } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { jobListings, pastedDescriptions } from "./db/schema.ts";
import type { Viewer } from "./viewer.ts";

// Sample Job Listings are shared by every Demo Account, so their stored dates can't be
// relative to any one account. The demo seed stores them relative to this fixed anchor,
// and viewerJobListings shifts them to each Demo Account's own creation time.
export const SAMPLE_DATES_ANCHOR = new Date("2026-01-01T00:00:00Z");

// The Job Listings this viewer may see, as they should see them. Every query that reads
// Job Listings for an account selects from this instead of the jobListings table, so it
// can't forget a rule:
// - Who may see which: fetched ones are for everyone, hand-added ones only for the User
//   who added them, and sample ones only for Demo Accounts, so real Users never see
//   fictional companies.
// - postedAt as the viewer sees it: a sample Job Listing is dated relative to the
//   Demo Account's creation, so every Demo Account's copy looks freshly made.
// - arrivedAt, when the app first had it, for "new since your last visit": a sample Job Listing
//   arrives when it was posted.
// - The full description the viewer pasted, when the Job Listing came without one.
// Takes the database or a transaction.
export function viewerJobListings(db: Pick<Database, "select">, viewer: Viewer) {
  const kinds = [
    eq(jobListings.kind, "fetched"),
    and(eq(jobListings.kind, "hand_added"), eq(jobListings.ownerUserId, viewer.userId)),
  ];
  if (viewer.kind === "demo") kinds.push(eq(jobListings.kind, "sample"));

  const shiftMs = viewer.createdAt.getTime() - SAMPLE_DATES_ANCHOR.getTime();
  const postedAt = sql<Date>`case when ${jobListings.kind} = 'sample'
    then ${jobListings.postedAt} + ${shiftMs} * interval '1 millisecond'
    else ${jobListings.postedAt} end`.mapWith(jobListings.postedAt);
  const arrivedAt =
    sql<Date>`case when ${jobListings.kind} = 'sample' then ${postedAt} else ${jobListings.createdAt} end`.mapWith(
      jobListings.createdAt,
    );

  // The same test as hasFullDescription.
  const hasOwn = sql`coalesce(length(regexp_replace(${jobListings.description}, '^\\s+|\\s+$', '', 'g')) >= ${MIN_FULL_DESCRIPTION_LENGTH}, false)`;
  const description = sql<string | null>`case when ${hasOwn} then ${jobListings.description}
    else coalesce(${pastedDescriptions.description}, ${jobListings.description}) end`;
  const descriptionPasted = sql<boolean>`(not ${hasOwn} and ${pastedDescriptions.description} is not null)`;

  return db
    .select({
      id: jobListings.id,
      kind: jobListings.kind,
      title: jobListings.title,
      companyName: jobListings.companyName,
      companyDomain: jobListings.companyDomain,
      locationText: jobListings.locationText,
      workMode: jobListings.workMode,
      salaryText: jobListings.salaryText,
      description: description.as("description"),
      descriptionPasted: descriptionPasted.as("description_pasted"),
      postedAt: postedAt.as("posted_at"),
      arrivedAt: arrivedAt.as("arrived_at"),
    })
    .from(jobListings)
    .leftJoin(
      pastedDescriptions,
      and(eq(pastedDescriptions.jobListingId, jobListings.id), eq(pastedDescriptions.userId, viewer.userId)),
    )
    .where(or(...kinds))
    .as("viewer_job_listings");
}

export type ViewerJobListings = ReturnType<typeof viewerJobListings>;
