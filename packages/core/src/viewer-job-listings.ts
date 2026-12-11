import { MIN_FULL_DESCRIPTION_LENGTH } from "@ardua/shared";
import type { HiddenBy } from "@ardua/shared";
import { and, eq, exists, isNull, or, sql, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import {
  applications,
  hiddenCompanies,
  hiddenJobListings,
  jobListings,
  pastedDescriptions,
} from "./db/schema.ts";
import { listingWords } from "./listing-words.ts";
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
// - No closed ones, so they leave search and Matches at once. With `closedToo`, a closed one the
//   viewer has an Application for is there as well: pages about an Application ask for that.
// - Hidden ones are left out. Only reads of one the viewer already holds, such as the job details
//   panel or an Application, ask for them with includeHidden; hiddenBy then says what hides each.
// Takes the database or a transaction.
export function viewerJobListings(
  db: Pick<Database, "select">,
  viewer: Viewer,
  { includeHidden = false, closedToo = false }: { includeHidden?: boolean; closedToo?: boolean } = {},
) {
  const kinds = [
    eq(jobListings.kind, "fetched"),
    and(eq(jobListings.kind, "hand_added"), eq(jobListings.ownerUserId, viewer.userId)),
  ];
  if (viewer.kind === "demo") kinds.push(eq(jobListings.kind, "sample"));

  const ownApplication = db
    .select({ id: applications.id })
    .from(applications)
    .where(and(eq(applications.jobListingId, jobListings.id), eq(applications.userId, viewer.userId)));
  const isOpen = isNull(jobListings.closedAt);
  const isShown = closedToo ? or(isOpen, exists(ownApplication)) : isOpen;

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
  // Nothing pasted comes first: it's nearly every Job Listing, and reading descriptions is slow.
  const noneOrOwn = sql`${pastedDescriptions.description} is null or ${hasOwn}`;
  const description = sql<string | null>`case when ${noneOrOwn} then ${jobListings.description}
    else ${pastedDescriptions.description} end`;
  const descriptionPasted = sql<boolean>`(${pastedDescriptions.description} is not null and not ${hasOwn})`;

  const checkLocation = sql<boolean>`coalesce(${jobListings.places} = '[]'::jsonb and ${jobListings.workMode} is distinct from 'remote', false)`;

  const jobListingHidden = exists(
    db
      .select({ one: sql`1` })
      .from(hiddenJobListings)
      .where(
        and(eq(hiddenJobListings.userId, viewer.userId), eq(hiddenJobListings.jobListingId, jobListings.id)),
      ),
  );
  const companyHidden = exists(
    db
      .select({ one: sql`1` })
      .from(hiddenCompanies)
      .where(
        and(
          eq(hiddenCompanies.userId, viewer.userId),
          eq(hiddenCompanies.normalizedCompanyName, jobListings.normalizedCompanyName),
        ),
      ),
  );
  const hiddenBy = sql<HiddenBy | null>`case when ${jobListingHidden} then 'job_listing'
    when ${companyHidden} then 'company' end`;

  return db
    .select({
      id: jobListings.id,
      kind: jobListings.kind,
      title: jobListings.title,
      companyName: jobListings.companyName,
      companyDomain: jobListings.companyDomain,
      locationText: jobListings.locationText,
      workMode: jobListings.workMode,
      // Fetched without saying where it is: neither a place nor that it's remote.
      checkLocation: checkLocation.as("check_location"),
      salaryText: jobListings.salaryText,
      description: description.as("description"),
      descriptionPasted: descriptionPasted.as("description_pasted"),
      postedAt: postedAt.as("posted_at"),
      arrivedAt: arrivedAt.as("arrived_at"),
      closedAt: jobListings.closedAt,
      wordingChangedAt: jobListings.wordingChangedAt,
      hiddenBy: hiddenBy.as("hidden_by"),
    })
    .from(jobListings)
    .leftJoin(
      pastedDescriptions,
      and(eq(pastedDescriptions.jobListingId, jobListings.id), eq(pastedDescriptions.userId, viewer.userId)),
    )
    .where(and(or(...kinds), isShown, includeHidden ? undefined : isNull(hiddenBy)))
    .as("viewer_job_listings");
}

export type ViewerJobListings = ReturnType<typeof viewerJobListings>;

// The condition for a Job Listing to say certain words, for a query over viewerJobListings: it looks
// them up in an index instead of reading descriptions. `query` is a Postgres tsquery of the words, in
// any case: the database puts it in lower case as the index does, so the two agree for every alphabet.
export function saysWords(listings: ViewerJobListings, viewer: Viewer, query: string): SQL {
  const pasted = listingWords(jobListings.title, jobListings.companyName, pastedDescriptions.description);
  return sql`${listings.id} in (
    select job_listings_saying(lower(${query})::tsquery)
    union all
    select ${jobListings.id} from ${jobListings}
      join ${pastedDescriptions} on ${pastedDescriptions.jobListingId} = ${jobListings.id}
      where ${pastedDescriptions.userId} = ${viewer.userId} and ${pasted} @@ lower(${query})::tsquery
  )`;
}
