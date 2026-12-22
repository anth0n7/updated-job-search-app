import type { Checklist, JobCard, JobDetails, MatchLabel, MatchRequirement, WarningTag } from "@ardua/shared";
import { and, eq, isNull, or, sql } from "drizzle-orm";
import type { Database, Tx } from "./db/client.ts";
import { applications, matches, type FrozenMatch } from "./db/schema.ts";
import { isFrozen } from "./is-frozen.ts";
import { countsTowardLabel, settleMatch } from "./label-rules.ts";

// What a Match means, in one place: how one is saved, and how it reads on a job card and
// in the job details panel's Match tab. Code that scores a Match hands its checklist to
// saveMatch, which settles it (label-rules.ts); code that shows one selects matchCardFields or
// matchTabFields and passes the row to matchOnCard or explainMatch, which take the stored
// verdicts as they are.

export interface ScoredMatch {
  userId: string;
  jobListingId: string;
  isLoose: boolean;
  // The Resume it was judged from; null for a Loose Match.
  resumeId: string | null;
  // As the AI filled it in, or already settled.
  checklist: Checklist;
  scoredBeforeProfileChange: boolean;
  scoredAt: Date;
  // Something it was judged from changed while it was being scored.
  needsRescoring?: boolean;
}

// Saves a User's Match for one Job Listing, replacing any earlier one (re-scoring) but keeping when
// the first was made. A frozen Application keeps the first one made.
// The label, final verdicts and the columns the Jobs feed filters and sorts by are settled here.
export async function saveMatch(db: Database | Tx, match: ScoredMatch): Promise<void> {
  const row = {
    ...match,
    ...settleMatch(match.checklist, { isLoose: match.isLoose }),
    checklistVersion: match.checklist.version,
    fromDeletedResume: false,
    needsRescoring: match.needsRescoring ?? false,
  };
  const { userId: _userId, jobListingId: _jobListingId, ...replace } = row;
  await db
    .insert(matches)
    .values({ ...row, firstScoredAt: match.scoredAt })
    .onConflictDoUpdate({ target: [matches.userId, matches.jobListingId], set: replace });

  const { label, isLoose, hasConflict, scoredBeforeProfileChange, fromDeletedResume, checklist } = row;
  const copy: FrozenMatch = {
    label,
    isLoose,
    hasConflict,
    scoredBeforeProfileChange,
    fromDeletedResume,
    checklist,
  };
  await db
    .update(applications)
    .set({ frozenMatch: copy })
    .where(
      and(
        eq(applications.userId, match.userId),
        eq(applications.jobListingId, match.jobListingId),
        isFrozen,
        isNull(applications.frozenMatch),
      ),
    );
}

// Says a User's Matches are out of date, such as after a new Primary Resume. Each stays as it is until
// it's scored again, by opening its Job Listing or ahead of time. Anything that makes a User's Matches
// out of date calls this.
export async function markForRescoring(tx: Tx, userId: string): Promise<void> {
  await tx.update(matches).set({ needsRescoring: true }).where(eq(matches.userId, userId));
}

// What becomes of a User's Matches when a Resume is about to be deleted. If it's their only one, its
// Matches go too, and what's scored next is a Loose Match. Otherwise the Matches judged from it stay,
// marked, until each is scored again.
export async function matchesLoseResume(
  tx: Tx,
  userId: string,
  resume: { id: string; isPrimary: boolean; isOnly: boolean },
): Promise<void> {
  const own = eq(matches.userId, userId);
  if (resume.isOnly) {
    await tx.delete(matches).where(and(own, eq(matches.isLoose, false)));
    return;
  }
  // A Match older than resumeId was judged from the Primary Resume.
  const older = and(isNull(matches.resumeId), eq(matches.isLoose, false));
  const judgedFromIt = or(eq(matches.resumeId, resume.id), resume.isPrimary ? older : undefined);
  await tx
    .update(matches)
    .set({ fromDeletedResume: true, needsRescoring: true })
    .where(and(own, judgedFromIt));
}

// The warning tags a Match shows on its card and in the Match tab.
function warningTags(m: {
  location: string;
  contradictory: boolean;
  scoredBeforeProfileChange: boolean;
  fromDeletedResume: boolean;
}) {
  const warnings: WarningTag[] = [];
  if (m.location === "unclear") warnings.push("Check location");
  if (m.contradictory) warnings.push("Check this");
  if (m.scoredBeforeProfileChange) warnings.push("Scored before your Profile changed");
  if (m.fromDeletedResume) warnings.push("From a Resume you deleted");
  return warnings;
}

// What a job card needs from the Match. The feed reads only these few checklist
// fields, not the whole checklist, to keep 200 cards light.
export const matchCardFields = {
  label: matches.label,
  hasConflict: matches.hasConflict,
  scoredBeforeProfileChange: matches.scoredBeforeProfileChange,
  fromDeletedResume: matches.fromDeletedResume,
  location: sql<string>`${matches.checklist}->>'location'`,
  locationQuote: sql<string>`${matches.checklist}->>'locationQuote'`,
  contradictory: sql<boolean>`(${matches.checklist}->>'contradictory')::boolean`,
};

type MatchCardRow = {
  label: MatchLabel;
  hasConflict: boolean;
  scoredBeforeProfileChange: boolean;
  fromDeletedResume: boolean;
  location: string;
  locationQuote: string;
  contradictory: boolean;
};

export function matchOnCard(m: MatchCardRow): NonNullable<JobCard["match"]> {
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
  fromDeletedResume: matches.fromDeletedResume,
  checklist: matches.checklist,
};

// The Match tab: the label explained, requirement by requirement.
export function explainMatch(
  m: FrozenMatch,
  { outOfDate }: { outOfDate: boolean },
): NonNullable<JobDetails["match"]> {
  const { checklist } = m;
  const requirements = checklist.requirements.map((r): MatchRequirement => ({
    kind: r.kind,
    mustHave: r.mustHave,
    countsTowardLabel: countsTowardLabel(r),
    verdict: r.verdict,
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
    outOfDate,
    warnings: warningTags({ ...checklist, ...m }),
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
