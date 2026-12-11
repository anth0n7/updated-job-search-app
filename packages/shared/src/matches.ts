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
  // Years of the same kind of work, and with adjacent work counted too. Absent from older Matches.
  yearsShown: z.number().nullable(),
  yearsWithAdjacent: z.number().optional(),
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
