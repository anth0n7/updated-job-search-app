import type { JobCard, JobListingTab, JobListingsResponse, WarningTag } from "@ardua/shared";
import { and, asc, desc, eq, gte, not, sql, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { SAMPLE_DATES_ANCHOR } from "./demo-accounts.ts";
import { applications, jobListings, matches } from "./db/schema.ts";
import type { Viewer } from "./viewer.ts";
import { visibleTo } from "./visibility.ts";

// New: Job Listings posted in the last 3 days.
export const NEW_WITHIN_MS = 3 * 24 * 60 * 60 * 1000;
const FEED_LIMIT = 200;

const countWhere = (condition: SQL) => sql<number>`count(*) filter (where ${condition})`.mapWith(Number);

// When a Job Listing was posted, as this viewer sees it. Sample Job Listings are
// stored relative to SAMPLE_DATES_ANCHOR and shown relative to the Demo Account's
// own creation, so every Demo Account's copy looks freshly made.
function postedAtFor(viewer: Viewer): SQL<Date> {
  const shiftMs = viewer.createdAt.getTime() - SAMPLE_DATES_ANCHOR.getTime();
  return sql<Date>`case when ${jobListings.kind} = 'sample'
    then ${jobListings.postedAt} + ${shiftMs} * interval '1 millisecond'
    else ${jobListings.postedAt} end`.mapWith(jobListings.postedAt);
}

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
  const newSince = new Date(now.getTime() - NEW_WITHIN_MS);
  const postedAt = postedAtFor(viewer);
  const isNew = gte(postedAt, newSince);
  const scope = and(eq(matches.userId, viewer.userId), visibleTo(viewer))!;

  const tabFilter: Record<JobListingTab, SQL> = {
    "for-you": not(matches.hasConflict),
    new: and(not(matches.hasConflict), isNew)!,
    "not-for-you": eq(matches.hasConflict, true),
  };
  const order: Record<JobListingTab, SQL[]> = {
    // match_label is a Postgres enum declared best-first, so it sorts by rank.
    "for-you": [asc(matches.label), desc(matches.isTargetRole), asc(matches.missedMustHaves), desc(postedAt)],
    new: [desc(postedAt)],
    "not-for-you": [desc(postedAt)],
  };

  const rows = await db
    .select({
      id: jobListings.id,
      title: jobListings.title,
      companyName: jobListings.companyName,
      companyDomain: jobListings.companyDomain,
      locationText: jobListings.locationText,
      workMode: jobListings.workMode,
      salaryText: jobListings.salaryText,
      postedAt,
      label: matches.label,
      hasConflict: matches.hasConflict,
      scoredBeforeProfileChange: matches.scoredBeforeProfileChange,
      location: sql<string>`${matches.checklist}->>'location'`,
      locationQuote: sql<string>`${matches.checklist}->>'locationQuote'`,
      contradictory: sql<boolean>`(${matches.checklist}->>'contradictory')::boolean`,
      applicationStage: applications.stage,
    })
    .from(matches)
    .innerJoin(jobListings, eq(jobListings.id, matches.jobListingId))
    .leftJoin(
      applications,
      and(eq(applications.jobListingId, jobListings.id), eq(applications.userId, viewer.userId)),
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
    .innerJoin(jobListings, eq(jobListings.id, matches.jobListingId))
    .where(scope);

  return {
    jobListings: rows.map((r): JobCard => {
      const warnings: WarningTag[] = [];
      if (r.location === "unclear") warnings.push("Check location");
      if (r.contradictory) warnings.push("Check this");
      if (r.scoredBeforeProfileChange) warnings.push("Scored before your Profile changed");
      return {
        id: r.id,
        title: r.title,
        companyName: r.companyName,
        companyDomain: r.companyDomain,
        locationText: r.locationText,
        workMode: r.workMode,
        salaryText: r.salaryText,
        postedAt: r.postedAt.toISOString(),
        match: { label: r.label, warnings, conflictQuote: r.hasConflict ? r.locationQuote : null },
        applicationStage: r.applicationStage,
      };
    }),
    counts: { "for-you": counts!.forYou, new: counts!.new, "not-for-you": counts!.notForYou },
  };
}
