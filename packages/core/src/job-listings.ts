import type { JobCard, JobDetails, JobListingTab, JobListingsResponse } from "@ardua/shared";
import { and, asc, desc, eq, gte, not, sql, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { applications, matches } from "./db/schema.ts";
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
  const scope = eq(matches.userId, viewer.userId);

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

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The job details panel: one Job Listing the viewer may see, with their Match explained.
// Null when the id isn't a Job Listing this viewer may see.
export async function getJobDetails(db: Database, viewer: Viewer, id: string): Promise<JobDetails | null> {
  if (!UUID.test(id)) return null;
  const listings = viewerJobListings(db, viewer);
  const [row] = await db
    .select({
      id: listings.id,
      title: listings.title,
      companyName: listings.companyName,
      companyDomain: listings.companyDomain,
      locationText: listings.locationText,
      workMode: listings.workMode,
      salaryText: listings.salaryText,
      description: listings.description,
      postedAt: listings.postedAt,
      kind: listings.kind,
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

  const { match, postedAt, kind, ...listing } = row;
  return {
    ...listing,
    handAdded: kind === "hand_added",
    postedAt: postedAt.toISOString(),
    match: match ? explainMatch(match) : null,
  };
}
