import { hasFullDescription } from "@ardua/shared";
import type { JobCard, JobDetails, JobListingTab, JobListingsResponse } from "@ardua/shared";
import { and, asc, desc, eq, gte, ne, not, sql, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { applications, jobListingSources, matches } from "./db/schema.ts";
import { outsideProfile } from "./profile-filter.ts";
import { getPreferences } from "./profiles.ts";
import { explainMatch, matchCardFields, matchOnCard, matchTabFields } from "./matches.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// New: Job Listings posted in the last 3 days.
export const NEW_WITHIN_MS = 3 * 24 * 60 * 60 * 1000;
const FEED_LIMIT = 200;

const countWhere = (condition: SQL) => sql<number>`count(*) filter (where ${condition})`.mapWith(Number);

// The Jobs feed: the viewer's Matched Job Listings, filtered by tab.
// - For you: everything without a conflict, ranked by label, then target roles
//   before related ones, then fewest missed must-haves, then newest.
// - New: posted in the last 3 days, newest first.
// - Probably not for you: the checklist found a conflict with the Profile.
export async function listJobsFeed(
  db: Database,
  viewer: Viewer,
  tab: JobListingTab,
  now: Date,
): Promise<JobListingsResponse> {
  const listings = viewerJobListings(db, viewer);
  const newSince = new Date(now.getTime() - NEW_WITHIN_MS);
  const isNew = gte(listings.postedAt, newSince);
  // A hand-added Job Listing is already the viewer's own find: it's on the Applications page.
  const scope = and(eq(matches.userId, viewer.userId), ne(listings.kind, "hand_added"))!;

  const tabFilter: Record<JobListingTab, SQL> = {
    "for-you": not(matches.hasConflict),
    new: and(not(matches.hasConflict), isNew)!,
    "not-for-you": eq(matches.hasConflict, true),
  };
  const order: Record<JobListingTab, SQL[]> = {
    // match_label is a Postgres enum declared best-first, so it sorts by rank.
    "for-you": [
      asc(matches.label),
      desc(matches.isTargetRole),
      asc(matches.missedMustHaves),
      desc(listings.postedAt),
    ],
    new: [desc(listings.postedAt)],
    "not-for-you": [desc(listings.postedAt)],
  };

  const rows = await db
    .select({
      id: listings.id,
      title: listings.title,
      companyName: listings.companyName,
      companyDomain: listings.companyDomain,
      locationText: listings.locationText,
      workMode: listings.workMode,
      checkLocation: listings.checkLocation,
      salaryText: listings.salaryText,
      postedAt: listings.postedAt,
      match: matchCardFields,
      applicationStage: applications.stage,
    })
    .from(matches)
    .innerJoin(listings, eq(listings.id, matches.jobListingId))
    .leftJoin(
      applications,
      and(eq(applications.jobListingId, listings.id), eq(applications.userId, viewer.userId)),
    )
    .where(and(scope, tabFilter[tab]))
    .orderBy(...order[tab])
    .limit(FEED_LIMIT);

  const [counts] = await db
    .select({
      forYou: countWhere(tabFilter["for-you"]),
      new: countWhere(tabFilter.new),
      notForYou: countWhere(tabFilter["not-for-you"]),
    })
    .from(matches)
    .innerJoin(listings, eq(listings.id, matches.jobListingId))
    .where(scope);

  return {
    jobListings: rows.map(({ postedAt, match, ...card }): JobCard => ({
      ...card,
      postedAt: postedAt.toISOString(),
      match: matchOnCard(match),
    })),
    counts: { "for-you": counts!.forYou, new: counts!.new, "not-for-you": counts!.notForYou },
  };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The job details panel: one Job Listing the viewer may see, with their Match explained.
// Null when the id isn't a Job Listing this viewer may see. A hidden one still opens, to undo it
// or from its Application.
export async function getJobDetails(db: Database, viewer: Viewer, id: string): Promise<JobDetails | null> {
  if (!UUID.test(id)) return null;
  const listings = viewerJobListings(db, viewer, { includeHidden: true, closedToo: true });
  const [row] = await db
    .select({
      id: listings.id,
      title: listings.title,
      companyName: listings.companyName,
      companyDomain: listings.companyDomain,
      locationText: listings.locationText,
      workMode: listings.workMode,
      checkLocation: listings.checkLocation,
      salaryText: listings.salaryText,
      description: listings.description,
      descriptionPasted: listings.descriptionPasted,
      postedAt: listings.postedAt,
      kind: listings.kind,
      hiddenBy: listings.hiddenBy,
      match: matchTabFields,
      applicationId: applications.id,
      applicationStage: applications.stage,
    })
    .from(listings)
    .leftJoin(matches, and(eq(matches.jobListingId, listings.id), eq(matches.userId, viewer.userId)))
    .leftJoin(
      applications,
      and(eq(applications.jobListingId, listings.id), eq(applications.userId, viewer.userId)),
    )
    .where(eq(listings.id, id));
  if (!row) return null;

  const sources = await db
    .select({
      provider: jobListingSources.provider,
      url: jobListingSources.url,
      lastSeenAt: jobListingSources.lastSeenAt,
    })
    .from(jobListingSources)
    .where(eq(jobListingSources.jobListingId, row.id))
    .orderBy(asc(jobListingSources.firstSeenAt));

  const { match, postedAt, kind, ...listing } = row;
  return {
    ...listing,
    handAdded: kind === "hand_added",
    sources: sources.map((s) => ({ ...s, lastSeenAt: s.lastSeenAt.toISOString() })),
    postedAt: postedAt.toISOString(),
    match: match ? explainMatch(match) : null,
    unscored: match ? null : await whyUnscored(db, viewer, row),
  };
}

// Why a Job Listing has no Match yet, or that it's ready to be scored.
async function whyUnscored(
  db: Database,
  viewer: Viewer,
  listing: Pick<JobDetails, "title" | "locationText" | "workMode" | "description" | "hiddenBy"> & {
    kind: string;
  },
): Promise<NonNullable<JobDetails["unscored"]>> {
  if (listing.hiddenBy) return { reason: "hidden", detail: null };
  if (viewer.kind === "demo" && listing.kind !== "fetched") return { reason: "not_in_demo", detail: null };
  if (!hasFullDescription(listing.description)) {
    return { reason: "not_enough_detail", detail: null };
  }
  const prefs = await getPreferences(db, viewer);
  const outside = prefs && outsideProfile(listing, prefs);
  return outside ? { reason: "outside_profile", detail: outside } : { reason: "ready", detail: null };
}
