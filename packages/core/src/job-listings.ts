import { hasFullDescription, needsCredit, providerNames } from "@ardua/shared";
import type { JobCard, JobDetails, JobListingTab, JobListingsResponse, SearchCriteria } from "@ardua/shared";
import { and, asc, desc, eq, gte, inArray, isNotNull, ne, sql, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { applications, jobListingSources, matches } from "./db/schema.ts";
import { sourceRank } from "./fetching/duplicates.ts";
import { outsideProfile } from "./profile-filter.ts";
import { getPreferences } from "./profiles.ts";
import { explainMatch, matchCardFields, matchOnCard, matchTabFields } from "./matches.ts";
import { fitsSearch, withSearchTimeout } from "./search.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// New: Job Listings posted in the last 3 days.
export const NEW_WITHIN_MS = 3 * 24 * 60 * 60 * 1000;
const FEED_LIMIT = 200;

// How many rows a condition holds for, before any limit.
const countWhere = (condition: SQL) =>
  sql<number>`count(*) filter (where ${condition}) over ()`.mapWith(Number);

// The Jobs feed: the viewer's Matched Job Listings, filtered by tab.
// - For you: everything without a conflict, ranked by label, then target roles
//   before related ones, then fewest missed must-haves, then newest.
// - New: posted in the last 3 days, newest first.
// - Probably not for you: the checklist found a conflict with the Profile.
// Given search criteria, the tabs hold the Job Listings that fit them instead, Matched or not:
// ones without a Match are under For you, after the ranked ones.
// A search is given up on when it takes too long (SearchTooBroadError).
export async function listJobsFeed(
  db: Database,
  viewer: Viewer,
  tab: JobListingTab,
  now: Date,
  criteria: SearchCriteria | null = null,
): Promise<JobListingsResponse> {
  return criteria
    ? withSearchTimeout(db, (tx) => jobsFeed(tx, viewer, tab, now, criteria))
    : jobsFeed(db, viewer, tab, now, null);
}

async function jobsFeed(
  db: Pick<Database, "select">,
  viewer: Viewer,
  tab: JobListingTab,
  now: Date,
  criteria: SearchCriteria | null,
): Promise<JobListingsResponse> {
  const listings = viewerJobListings(db, viewer);
  const newSince = new Date(now.getTime() - NEW_WITHIN_MS);
  const isNew = gte(listings.postedAt, newSince);
  const ownMatch = and(eq(matches.jobListingId, listings.id), eq(matches.userId, viewer.userId));
  const scope = criteria
    ? fitsSearch(listings, viewer, criteria, now)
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

  // Every tab is counted as one is listed, so a search runs once. Other tabs' rows sort last.
  const found = await db
    .select({
      inTab: sql<boolean>`${tabFilter[tab]}`,
      counts: {
        "for-you": countWhere(tabFilter["for-you"]),
        new: countWhere(tabFilter.new),
        "not-for-you": countWhere(tabFilter["not-for-you"]),
      },
      card: {
        id: listings.id,
        title: listings.title,
        companyName: listings.companyName,
        companyDomain: listings.companyDomain,
        locationText: listings.locationText,
        workMode: listings.workMode,
        checkLocation: listings.checkLocation,
        salaryText: listings.salaryText,
        applicationStage: applications.stage,
      },
      postedAt: listings.postedAt,
      kind: listings.kind,
      arrivedAt: listings.arrivedAt,
      match: matchCardFields,
    })
    .from(listings)
    .leftJoin(matches, ownMatch)
    .leftJoin(
      applications,
      and(eq(applications.jobListingId, listings.id), eq(applications.userId, viewer.userId)),
    )
    .where(scope)
    .orderBy(desc(sql`${tabFilter[tab]}`), ...order[tab])
    .limit(FEED_LIMIT);
  const rows = found.filter((row) => row.inTab);

  const sources = await sourcesOf(
    db,
    rows.filter((row) => row.kind === "fetched").map((row) => row.card.id),
  );

  return {
    jobListings: rows.map(({ card, postedAt, kind, arrivedAt, match }): JobCard => ({
      ...card,
      postedAt: postedAt.toISOString(),
      source: sourceOf({ kind, arrivedAt }, sources.get(card.id)),
      credits: (sources.get(card.id) ?? []).flatMap(({ provider, url }) =>
        needsCredit(provider) ? { provider, url } : [],
      ),
      match: match ? matchOnCard(match) : null,
    })),
    counts: found[0]?.counts ?? { "for-you": 0, new: 0, "not-for-you": 0 },
  };
}

type JobSourceOf = Pick<typeof jobListingSources.$inferSelect, "provider" | "url" | "lastSeenAt">;

// Every Job Source each of these Job Listings was found on, by Job Listing id. Ones it's still on
// come first, and of those the company's own.
export async function sourcesOf(
  db: Pick<Database, "select">,
  jobListingIds: string[],
): Promise<Map<string, JobSourceOf[]>> {
  const found = new Map<string, JobSourceOf[]>();
  if (jobListingIds.length === 0) return found;
  const rows = await db
    .select({
      jobListingId: jobListingSources.jobListingId,
      provider: jobListingSources.provider,
      url: jobListingSources.url,
      lastSeenAt: jobListingSources.lastSeenAt,
    })
    .from(jobListingSources)
    .where(inArray(jobListingSources.jobListingId, jobListingIds))
    .orderBy(sql`${jobListingSources.closedAt} is not null`, ...sourceRank());
  for (const { jobListingId, ...source } of rows) {
    found.set(jobListingId, [...(found.get(jobListingId) ?? []), source]);
  }
  return found;
}

// Where a fetched Job Listing came from, for its card. Without a record of its Job Source, only
// when it arrived.
function sourceOf(
  listing: { kind: string; arrivedAt: Date },
  [source]: JobSourceOf[] = [],
): JobCard["source"] {
  if (listing.kind !== "fetched") return null;
  if (!source) return { fetchedAt: listing.arrivedAt.toISOString(), name: null, url: null };
  return {
    fetchedAt: source.lastSeenAt.toISOString(),
    name: providerNames[source.provider],
    url: source.url,
  };
}

export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// When a Job Listing's wording changed after an Application's copy of it was taken; null if it hasn't.
export function changedSince(frozenAt: Date | null, wordingChangedAt: Date | null): string | null {
  return frozenAt && wordingChangedAt && wordingChangedAt > frozenAt ? wordingChangedAt.toISOString() : null;
}

// The job details panel: one Job Listing the viewer may see, with their Match explained. Both are
// the Application's own copies once it's frozen.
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
      arrivedAt: listings.arrivedAt,
      kind: listings.kind,
      closedAt: listings.closedAt,
      wordingChangedAt: listings.wordingChangedAt,
      hiddenBy: listings.hiddenBy,
      match: { ...matchTabFields, needsRescoring: matches.needsRescoring },
      frozenAt: applications.frozenAt,
      frozenJobListing: applications.frozenJobListing,
      frozenMatch: applications.frozenMatch,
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

  const sources = (await sourcesOf(db, [id])).get(row.id) ?? [];
  const { postedAt, arrivedAt, kind, closedAt, wordingChangedAt, ...rest } = row;
  const { match: currentMatch, frozenAt, frozenJobListing, frozenMatch, ...current } = rest;
  const { url: frozenUrl = null, ...kept } = frozenJobListing ?? {};
  const listing = { ...current, ...kept };
  const match = frozenMatch ?? currentMatch;
  // A frozen Match stays as it is, so it's never out of date.
  const outOfDate = !frozenMatch && !!currentMatch?.needsRescoring;
  const toScore = !match || outOfDate ? await whyUnscored(db, viewer, { ...listing, kind }) : null;
  return {
    job: {
      ...listing,
      // Text a kept Match was made from stays as it is.
      descriptionPasted: listing.descriptionPasted && !frozenMatch,
      closedAt: closedAt?.toISOString() ?? null,
      listingChangedAt: changedSince(frozenAt, wordingChangedAt),
      originalUrl: frozenUrl ?? sources[0]?.url ?? null,
      source: sourceOf({ kind, arrivedAt }, sources),
      handAdded: kind === "hand_added",
      sources: sources.map((s) => ({ ...s, lastSeenAt: s.lastSeenAt.toISOString() })),
      postedAt: postedAt.toISOString(),
      match: match ? explainMatch(match, { outOfDate }) : null,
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
