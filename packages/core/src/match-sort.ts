import { countsTowardLabel, judgedVerdict, type Checklist } from "@ardua/shared";

export interface MatchSortColumns {
  isTargetRole: boolean;
  // Must-haves not fully met (partial or not met). Soft traits and unverified quotes never count.
  missedMustHaves: number;
  // The checklist found a conflict with the Profile: Probably not for you.
  hasConflict: boolean;
}

// The columns the Jobs feed filters and sorts by, stored beside each Match so the
// feed never has to read the checklist JSON.
export function matchSortColumns(checklist: Checklist): MatchSortColumns {
  const missed = checklist.requirements.filter((r) => {
    const verdict = judgedVerdict(r);
    return countsTowardLabel(r) && (verdict === "partial" || verdict === "not_met");
  });
  return {
    isTargetRole: checklist.work === "target",
    missedMustHaves: missed.length,
    hasConflict: checklist.location === "conflict",
  };
}
