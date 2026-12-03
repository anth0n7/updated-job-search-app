import { z } from "zod";

// Best first: the database enum keeps this order, and the Jobs feed sorts by it.
export const matchLabels = ["strong", "good", "possible", "stretch", "unlikely"] as const;
export type MatchLabel = (typeof matchLabels)[number];

export const CHECKLIST_VERSION = 1;

export const requirementKinds = ["skill", "experience", "credential", "eligibility", "soft"] as const;
export const verdicts = ["met", "partial", "not_met", "unknown"] as const;
export type Verdict = (typeof verdicts)[number];

// One stated requirement of a Job Listing, judged against the User.
export const checklistRequirement = z.object({
  kind: z.enum(requirementKinds),
  mustHave: z.boolean(),
  yearsRequired: z.number().nullable(),
  yearsShown: z.number().nullable(),
  verdict: z.enum(verdicts),
  // Exact words from the Job Listing.
  listingQuote: z.string(),
  // Exact words from the Primary Resume or Profile; "" when there is no evidence.
  evidenceQuote: z.string(),
  // Where evidenceQuote came from. "profile" renders as "From your Profile".
  evidenceSource: z.enum(["resume", "profile", "none"]),
  // false: the quote wasn't found after a retry, so the row shows "Couldn't verify".
  verified: z.boolean(),
});
export type ChecklistRequirement = z.infer<typeof checklistRequirement>;

// The stored result of one Match: the same shape the AI returns, plus code's verification.
export const checklist = z.object({
  version: z.literal(CHECKLIST_VERSION),
  work: z.enum(["target", "related", "unrelated"]),
  location: z.enum(["ok", "unclear", "conflict"]),
  locationQuote: z.string(),
  // The listing contradicts itself; shown as "Check this".
  contradictory: z.boolean(),
  summary: z.string(),
  requirements: z.array(checklistRequirement),
});
export type Checklist = z.infer<typeof checklist>;

// The verdict code acts on. A quote that couldn't be verified is unknown, whatever
// the AI said, so it never counts for or against the User.
export function judgedVerdict(r: ChecklistRequirement): Verdict {
  return r.verified ? r.verdict : "unknown";
}

// Whether a requirement counts toward the label. Soft traits and nice-to-haves are
// shown, never counted.
export function countsTowardLabel(r: Pick<ChecklistRequirement, "mustHave" | "kind">): boolean {
  return r.mustHave && r.kind !== "soft";
}
