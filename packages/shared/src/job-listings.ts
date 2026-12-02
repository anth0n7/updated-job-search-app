import { z } from "zod";

export const jobListingTabs = ["for-you", "new", "not-for-you"] as const;

export type JobListingTab = (typeof jobListingTabs)[number];

export const jobListingsQuery = z.object({
  tab: z.enum(jobListingTabs).default("for-you"),
});
export type JobListingsQuery = z.infer<typeof jobListingsQuery>;

export const jobListingSummary = z.object({
  id: z.string(),
  title: z.string(),
  companyName: z.string(),
  createdAt: z.iso.datetime(),
});
export type JobListingSummary = z.infer<typeof jobListingSummary>;

export const jobListingsResponse = z.object({
  jobListings: z.array(jobListingSummary),
});
export type JobListingsResponse = z.infer<typeof jobListingsResponse>;
