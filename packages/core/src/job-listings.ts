import {
  countsTowardLabel,
  judgedVerdict,
  type Checklist,
  type JobCard,
  type JobDetails,
  type JobListingTab,
  type JobListingsResponse,
  type MatchLabel,
  type MatchRequirement,
  type WarningTag,
} from "@ardua/shared";
import { and, asc, desc, eq, gte, not, sql, type SQL } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { applications, matches } from "./db/schema.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// New: Job Listings posted in the last 3 days.
export const NEW_WITHIN_MS = 3 * 24 * 60 * 60 * 1000;
const FEED_LIMIT = 200;

const countWhere = (condition: SQL) => sql<number>`count(*) filter (where ${condition})`.mapWith(Number);

// The warning tags a Match shows on its card and in the job details panel.
function warningTags(m: { location: string; contradictory: boolean; scoredBeforeProfileChange: boolean }) {
  const warnings: WarningTag[] = [];
  if (m.location === "unclear") warnings.push("Check location");
  if (m.contradictory) warnings.push("Check this");
  if (m.scoredBeforeProfileChange) warnings.push("Scored before your Profile changed");
  return warnings;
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
      label: matches.label,
      hasConflict: matches.hasConflict,
      scoredBeforeProfileChange: matches.scoredBeforeProfileChange,
      location: sql<string>`${matches.checklist}->>'location'`,
      locationQuote: sql<string>`${matches.checklist}->>'locationQuote'`,
      contradictory: sql<boolean>`(${matches.checklist}->>'contradictory')::boolean`,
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
    jobListings: rows.map((r): JobCard => {
      const warnings = warningTags(r);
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
      match: {
        label: matches.label,
        isLoose: matches.isLoose,
        hasConflict: matches.hasConflict,
        scoredBeforeProfileChange: matches.scoredBeforeProfileChange,
        checklist: matches.checklist,
      },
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

  const { match, postedAt, ...listing } = row;
  return {
    ...listing,
    postedAt: postedAt.toISOString(),
    match: match ? explainMatch(match) : null,
  };
}

function explainMatch(m: {
  label: MatchLabel;
  isLoose: boolean;
  hasConflict: boolean;
  scoredBeforeProfileChange: boolean;
  checklist: Checklist;
}): NonNullable<JobDetails["match"]> {
  const { checklist } = m;
  const requirements = checklist.requirements.map((r): MatchRequirement => ({
    kind: r.kind,
    mustHave: r.mustHave,
    countsTowardLabel: countsTowardLabel(r),
    verdict: judgedVerdict(r),
    verified: r.verified,
    listingQuote: r.listingQuote,
    evidenceQuote: r.evidenceQuote,
    evidenceSource: r.evidenceSource,
  }));
  const counted = requirements.filter((r) => r.countsTowardLabel);
  const tally = (v: MatchRequirement["verdict"]) => counted.filter((r) => r.verdict === v).length;
  return {
    label: m.label,
    isLoose: m.isLoose,
    summary: checklist.summary,
    warnings: warningTags({ ...checklist, scoredBeforeProfileChange: m.scoredBeforeProfileChange }),
    conflictQuote: m.hasConflict ? checklist.locationQuote : null,
    locationQuote: checklist.locationQuote,
    counts: {
      met: tally("met"),
      partial: tally("partial"),
      notMet: tally("not_met"),
      unknown: tally("unknown"),
    },
    requirements,
  };
}
