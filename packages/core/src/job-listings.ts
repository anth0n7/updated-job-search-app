import { hasFullDescription } from "@ardua/shared";
import type { JobCard, JobDetails, JobListingTab, JobListingsResponse, SearchCriteria } from "@ardua/shared";
import { and, asc, desc, eq, gte, isNotNull, ne, sql, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { applications, matches } from "./db/schema.ts";
import { outsideProfile } from "./profile-filter.ts";
import { getPreferences } from "./profiles.ts";
import { explainMatch, matchCardFields, matchOnCard, matchTabFields } from "./matches.ts";
import { fitsSearch } from "./search.ts";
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
// Given search criteria, the tabs hold the Job Listings that fit them instead, Matched or not:
// ones without a Match are under For you, after the ranked ones.
export async function listJobsFeed(
  db: Database,
  viewer: Viewer,
  tab: JobListingTab,
  now: Date,
  criteria: SearchCriteria | null = null,
): Promise<JobListingsResponse> {
  const listings = viewerJobListings(db, viewer);
  const newSince = new Date(now.getTime() - NEW_WITHIN_MS);
  const isNew = gte(listings.postedAt, newSince);
  const ownMatch = and(eq(matches.jobListingId, listings.id), eq(matches.userId, viewer.userId));
  const scope = criteria
    ? fitsSearch(listings, criteria, now)
    : // A hand-added Job Listing is already the viewer's own find: it's on the Applications page.
      and(isNotNull(matches.id), ne(listings.kind, "hand_added"))!;
  // False without a Match.
  const hasConflict = sql`${matches.hasConflict} is true`;
  const noConflict = sql`${matches.hasConflict} is not true`;

  const tabFilter: Record<JobListingTab, SQL> = {
    "for-you": noConflict,
    new: and(noConflict, isNew)!,
    "not-for-you": hasConflict,
  };
  const order: Record<JobListingTab, SQL[]> = {
    // match_label is a Postgres enum declared best-first, so it sorts by rank. No Match sorts last.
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
      kind: listings.kind,
      arrivedAt: listings.arrivedAt,
      match: matchCardFields,
      applicationStage: applications.stage,
    })
    .from(listings)
    .leftJoin(matches, ownMatch)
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
    .from(listings)
    .leftJoin(matches, ownMatch)
    .where(scope);

  return {
    jobListings: rows.map(({ postedAt, kind, arrivedAt, match, ...card }): JobCard => ({
      ...card,
      postedAt: postedAt.toISOString(),
      source: sourceOf({ kind, arrivedAt }),
      match: match ? matchOnCard(match) : null,
    })),
    counts: { "for-you": counts!.forYou, new: counts!.new, "not-for-you": counts!.notForYou },
  };
}

// Where a fetched Job Listing came from. The scheduled fetch (#23) will know the Job Source's name
// and link, and when it last saw the Job Listing; until then, only when it arrived.
function sourceOf(listing: { kind: string; arrivedAt: Date }): JobCard["source"] {
  if (listing.kind !== "fetched") return null;
  return { fetchedAt: listing.arrivedAt.toISOString(), name: null, url: null };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// The job details panel: one Job Listing the viewer may see, with their Match explained.
// Null when the id isn't a Job Listing this viewer may see. A hidden one still opens, to undo it
// or from its Application.
export async function getJobDetails(db: Database, viewer: Viewer, id: string): Promise<JobDetails | null> {
  return (await getJobToScore(db, viewer, id))?.job ?? null;
}

// The same, and whether it's ready to be scored: it has no Match or one that's out of date, and
// nothing stands in the way.
export async function getJobToScore(
  db: Database,
  viewer: Viewer,
  id: string,
): Promise<{ job: JobDetails; ready: boolean } | null> {
  if (!UUID.test(id)) return null;
  const listings = viewerJobListings(db, viewer, { includeHidden: true });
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
      descriptionPasted: listings.descriptionPasted,
      postedAt: listings.postedAt,
      arrivedAt: listings.arrivedAt,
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

  const { match, postedAt, arrivedAt, kind, ...listing } = row;
  const toScore = !match || match.needsRescoring ? await whyUnscored(db, viewer, row) : null;
  return {
    job: {
      ...listing,
      source: sourceOf({ kind, arrivedAt }),
      handAdded: kind === "hand_added",
      postedAt: postedAt.toISOString(),
      match: match ? explainMatch(match) : null,
      unscored: match ? null : toScore,
    },
    ready: toScore?.reason === "ready",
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
