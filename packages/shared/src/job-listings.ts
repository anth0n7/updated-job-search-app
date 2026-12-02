import { z } from "zod";
import { matchLabels } from "./matches.ts";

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
