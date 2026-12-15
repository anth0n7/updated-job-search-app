import type { Checklist, ChecklistRequirement, MatchLabel, Verdict } from "@ardua/shared";

// The rules that turn a checklist into a label (#6, #14). Haiku only fills in the checklist;
// everything here is code, so the same checklist always gets the same label.

// Required years up to this many short are partial, otherwise not met.
const PARTIAL_YEARS_SHORT = 1;
// More required years than this short is Unlikely.
const UNLIKELY_YEARS_SHORT = 2;

// Whether a requirement counts toward the label. Soft traits and nice-to-haves are
// shown, never counted.
export function countsTowardLabel(r: Pick<ChecklistRequirement, "mustHave" | "kind">): boolean {
  return r.mustHave && r.kind !== "soft";
}

// Whether the Job Listing asks for years that code can compare. Eligibility is never judged, and
// zero years asks for nothing.
export function statesYears<R extends Pick<ChecklistRequirement, "kind" | "yearsRequired">>(
  r: R,
): r is R & { yearsRequired: number } {
  return r.kind !== "eligibility" && (r.yearsRequired ?? 0) > 0;
}

// How many required years the User is short, counting adjacent work; 0 when none are required.
function yearsShort(r: ChecklistRequirement): number {
  return !statesYears(r) ? 0 : Math.max(0, r.yearsRequired - (r.yearsWithAdjacent ?? r.yearsShown ?? 0));
}

// The verdict stored for a requirement, once code has had its say over the AI's:
// - A quote that couldn't be verified is unknown, whatever the AI said, so it never counts for or
//   against the User.
// - Years are compared by code. Years reached only with adjacent work are partial.
// - Eligibility (work authorization, sponsorship) is never judged.
// - In a Loose Match, something missing from the Profile is unknown, not missing.
// Settling a settled verdict changes nothing.
function settledVerdict(r: ChecklistRequirement, { isLoose }: { isLoose: boolean }): Verdict {
  if (!r.verified || r.kind === "eligibility") return "unknown";
  if (isLoose && !r.yearsShown && (statesYears(r) || r.verdict === "not_met")) {
    return "unknown";
  }
  if (statesYears(r)) {
    const short = yearsShort(r);
    if ((r.yearsShown ?? 0) >= r.yearsRequired) return "met";
    return short <= PARTIAL_YEARS_SHORT ? "partial" : "not_met";
  }
  return r.verdict;
}

// The label for a checklist whose verdicts are settled.
function labelFor(checklist: Checklist, { isLoose }: { isLoose: boolean }): MatchLabel {
  const mustHaves = checklist.requirements.filter(countsTowardLabel);
  const verified = mustHaves.filter((r) => r.verified);
  const wayShort = (rows: ChecklistRequirement[]) => rows.some((r) => yearsShort(r) > UNLIKELY_YEARS_SHORT);

  if (isLoose) {
    const clearConflict =
      checklist.work === "unrelated" ||
      checklist.location === "conflict" ||
      wayShort(verified.filter((r) => r.yearsShown));
    return clearConflict ? "unlikely" : "possible";
  }

  const count = (v: Verdict) => mustHaves.filter((r) => r.verdict === v).length;
  if (checklist.work === "unrelated" || count("not_met") >= 2 || wayShort(verified)) return "unlikely";
  if (count("not_met") === 1 || count("partial") > count("met") || count("unknown") > mustHaves.length / 2) {
    return "stretch";
  }
  return checklist.work === "target" && count("partial") <= 1 ? "strong" : "good";
}

export interface SettledMatch {
  // The checklist with each verdict final: readers show and count them as they are.
  checklist: Checklist;
  label: MatchLabel;
  // What the Jobs feed filters and sorts by, stored beside the Match so the feed needn't read the
  // checklist. Target roles come before related ones in For you.
  isTargetRole: boolean;
  // Must-haves not fully met (partial or not met). Soft traits and unverified quotes never count.
  missedMustHaves: number;
  // The checklist found a conflict with the Profile: Probably not for you.
  hasConflict: boolean;
}

// Everything code decides about a Match from the checklist the AI filled in. Every Match is saved
// through this, so what's stored is final. Settling a settled checklist gives the same Match.
export function settleMatch(checklist: Checklist, { isLoose }: { isLoose: boolean }): SettledMatch {
  const settled: Checklist = {
    ...checklist,
    requirements: checklist.requirements.map((r) => ({ ...r, verdict: settledVerdict(r, { isLoose }) })),
  };
  const missed = settled.requirements.filter(
    (r) => countsTowardLabel(r) && (r.verdict === "partial" || r.verdict === "not_met"),
  );
  return {
    checklist: settled,
    label: labelFor(settled, { isLoose }),
    isTargetRole: settled.work === "target",
    missedMustHaves: missed.length,
    hasConflict: settled.location === "conflict",
  };
}
