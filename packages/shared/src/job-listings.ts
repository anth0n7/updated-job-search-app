import { z } from "zod";
import { matchLabels, requirementKinds, verdicts } from "./matches.ts";

export const jobListingTabs = ["for-you", "new", "not-for-you"] as const;

export type JobListingTab = (typeof jobListingTabs)[number];

export const jobListingsQuery = z.object({
  tab: z.enum(jobListingTabs).default("for-you"),
});
export type JobListingsQuery = z.infer<typeof jobListingsQuery>;

export const workModes = ["remote", "hybrid", "on_site"] as const;

export const stages = ["saved", "applied", "interviewing", "offer", "rejected", "withdrawn"] as const;
export type Stage = (typeof stages)[number];

export const warningTags = ["Check location", "Check this", "Scored before your Profile changed"] as const;
export type WarningTag = (typeof warningTags)[number];

// One job card in the Jobs feed.
export const jobCard = z.object({
  id: z.string(),
  title: z.string(),
  companyName: z.string(),
  companyDomain: z.string().nullable(),
  locationText: z.string().nullable(),
  workMode: z.enum(workModes).nullable(),
  salaryText: z.string().nullable(),
  postedAt: z.iso.datetime(),
  match: z.object({
    label: z.enum(matchLabels),
    warnings: z.array(z.enum(warningTags)),
    // Why it's in Probably not for you: the listing's own words.
    conflictQuote: z.string().nullable(),
  }),
  applicationStage: z.enum(stages).nullable(),
});
export type JobCard = z.infer<typeof jobCard>;

export const jobListingsResponse = z.object({
  jobListings: z.array(jobCard),
  counts: z.object({ "for-you": z.number(), new: z.number(), "not-for-you": z.number() }),
});
export type JobListingsResponse = z.infer<typeof jobListingsResponse>;

// One requirement as the Match tab shows it. A quote that couldn't be verified is
// shown as "Couldn't verify" and judged unknown, whatever the AI said.
export const matchRequirement = z.object({
  kind: z.enum(requirementKinds),
  mustHave: z.boolean(),
  // false for soft traits and nice-to-haves: shown, never counted.
  countsTowardLabel: z.boolean(),
  verdict: z.enum(verdicts),
  verified: z.boolean(),
  listingQuote: z.string(),
  evidenceQuote: z.string(),
  evidenceSource: z.enum(["resume", "profile", "none"]),
});
export type MatchRequirement = z.infer<typeof matchRequirement>;

// The job details panel: a Job Listing and, when it has one, the viewer's Match explained.
export const jobDetails = jobCard.omit({ match: true }).extend({
  description: z.string().nullable(),
  // Added by the viewer through "Add a job you found elsewhere".
  handAdded: z.boolean(),
  // The viewer's Application for this Job Listing, if they saved it.
  applicationId: z.string().nullable(),
  match: z
    .object({
      label: z.enum(matchLabels),
      isLoose: z.boolean(),
      summary: z.string(),
      warnings: z.array(z.enum(warningTags)),
      conflictQuote: z.string().nullable(),
      // The listing's own words about where the job is.
      locationQuote: z.string(),
      counts: z.object({ met: z.number(), partial: z.number(), notMet: z.number(), unknown: z.number() }),
      requirements: z.array(matchRequirement),
    })
    .nullable(),
});
export type JobDetails = z.infer<typeof jobDetails>;
