import type {
  Checklist,
  ChecklistRequirement,
  JobCard,
  JobDetails,
  MatchLabel,
  MatchRequirement,
  Verdict,
  WarningTag,
} from "@ardua/shared";
import { sql } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { matches } from "./db/schema.ts";

// What a Match means, in one place: how one is saved, and how it reads on a job card and
// in the job details panel's Match tab. Code that scores a Match hands its checklist to
// saveMatch; code that shows one selects matchCardFields or matchTabFields and passes the
// row to matchOnCard or explainMatch.

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

export interface ScoredMatch {
  userId: string;
  jobListingId: string;
  label: MatchLabel;
  isLoose: boolean;
  checklist: Checklist;
  scoredBeforeProfileChange: boolean;
  scoredAt: Date;
}

// Saves a User's Match for one Job Listing, replacing any earlier one (re-scoring).
// The columns the Jobs feed filters and sorts by are worked out from the checklist here.
export async function saveMatch(db: Database | Tx, match: ScoredMatch): Promise<void> {
  const row = {
    ...match,
    ...sortColumns(match.checklist),
    checklistVersion: match.checklist.version,
  };
  const { userId: _userId, jobListingId: _jobListingId, ...replace } = row;
  await db
    .insert(matches)
    .values(row)
    .onConflictDoUpdate({ target: [matches.userId, matches.jobListingId], set: replace });
}

// Stored beside each Match so the Jobs feed can filter and sort without reading the checklist.
function sortColumns(checklist: Checklist) {
  const missed = checklist.requirements.filter((r) => {
    const verdict = judgedVerdict(r);
    return countsTowardLabel(r) && (verdict === "partial" || verdict === "not_met");
  });
  return {
    // Target roles come before related ones in For you.
    isTargetRole: checklist.work === "target",
    // Must-haves not fully met (partial or not met). Soft traits and unverified quotes never count.
    missedMustHaves: missed.length,
    // The checklist found a conflict with the Profile: Probably not for you.
    hasConflict: checklist.location === "conflict",
  };
}

// The verdict code acts on. A quote that couldn't be verified is unknown, whatever
// the AI said, so it never counts for or against the User.
function judgedVerdict(r: ChecklistRequirement): Verdict {
  return r.verified ? r.verdict : "unknown";
}

// Whether a requirement counts toward the label. Soft traits and nice-to-haves are
// shown, never counted.
function countsTowardLabel(r: Pick<ChecklistRequirement, "mustHave" | "kind">): boolean {
  return r.mustHave && r.kind !== "soft";
}

// The warning tags a Match shows on its card and in the Match tab.
function warningTags(m: { location: string; contradictory: boolean; scoredBeforeProfileChange: boolean }) {
  const warnings: WarningTag[] = [];
  if (m.location === "unclear") warnings.push("Check location");
  if (m.contradictory) warnings.push("Check this");
  if (m.scoredBeforeProfileChange) warnings.push("Scored before your Profile changed");
  return warnings;
}

// What a job card needs from the Match. The feed reads only these few checklist
// fields, not the whole checklist, to keep 200 cards light.
export const matchCardFields = {
  label: matches.label,
  hasConflict: matches.hasConflict,
  scoredBeforeProfileChange: matches.scoredBeforeProfileChange,
  location: sql<string>`${matches.checklist}->>'location'`,
  locationQuote: sql<string>`${matches.checklist}->>'locationQuote'`,
  contradictory: sql<boolean>`(${matches.checklist}->>'contradictory')::boolean`,
};

type MatchCardRow = {
  label: MatchLabel;
  hasConflict: boolean;
  scoredBeforeProfileChange: boolean;
  location: string;
  locationQuote: string;
  contradictory: boolean;
};

export function matchOnCard(m: MatchCardRow): JobCard["match"] {
  return {
    label: m.label,
    warnings: warningTags(m),
    conflictQuote: m.hasConflict ? m.locationQuote : null,
  };
}

// What the Match tab needs from the Match.
export const matchTabFields = {
  label: matches.label,
  isLoose: matches.isLoose,
  hasConflict: matches.hasConflict,
  scoredBeforeProfileChange: matches.scoredBeforeProfileChange,
  checklist: matches.checklist,
};

type MatchTabRow = {
  label: MatchLabel;
  isLoose: boolean;
  hasConflict: boolean;
  scoredBeforeProfileChange: boolean;
  checklist: Checklist;
};

// The Match tab: the label explained, requirement by requirement.
export function explainMatch(m: MatchTabRow): NonNullable<JobDetails["match"]> {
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
