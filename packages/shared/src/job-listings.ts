import { z } from "zod";
import { providers, remoteProviders } from "./fetching.ts";
import { matchLabels, requirementKinds, verdicts } from "./matches.ts";

export const jobListingTabs = ["for-you", "new", "not-for-you"] as const;

export type JobListingTab = (typeof jobListingTabs)[number];

export const workModes = ["remote", "hybrid", "on_site"] as const;

export const stages = ["saved", "applied", "interviewing", "offer", "rejected", "withdrawn"] as const;
export type Stage = (typeof stages)[number];

export const warningTags = [
  "Check location",
  "Check this",
  "Scored before your Profile changed",
  "From a Resume you deleted",
] as const;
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
  // It was fetched without saying where it is, so it may not be in the US: shown as "Check location".
  checkLocation: z.boolean(),
  postedAt: z.iso.datetime(),
  // Where a fetched Job Listing came from; null for sample and hand-added ones.
  source: z
    .object({
      fetchedAt: z.iso.datetime(),
      // The Job Source's name and its own page for the Job Listing, when known.
      name: z.string().nullable(),
      url: z.string().nullable(),
    })
    .nullable(),
  // The Job Sources whose terms ask for credit, with its page on each.
  credits: z.array(z.object({ provider: z.enum(remoteProviders), url: z.string() })),
  // Null for a search result without a Match yet. Without a search, every card has one.
  match: z
    .object({
      label: z.enum(matchLabels),
      warnings: z.array(z.enum(warningTags)),
      // Why it's in Probably not for you: the listing's own words.
      conflictQuote: z.string().nullable(),
    })
    .nullable(),
  applicationStage: z.enum(stages).nullable(),
});
export type JobCard = z.infer<typeof jobCard>;

export const jobListingsResponse = z.object({
  jobListings: z.array(jobCard),
  counts: z.object({ "for-you": z.number(), new: z.number(), "not-for-you": z.number() }),
});
export type JobListingsResponse = z.infer<typeof jobListingsResponse>;

// GET /api/scoring: the viewer's Job Listings waiting to be scored ahead of time, and whether they
// can be: not at their AI limit this month (capped), or while the app can't use AI (paused).
export const scoringResponse = z.object({
  waiting: z.number(),
  standing: z.enum(["ok", "capped", "paused"]),
});
export type ScoringResponse = z.infer<typeof scoringResponse>;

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

// A description shorter than this (or none) isn't enough to score: "Not enough detail to match".
export const MIN_FULL_DESCRIPTION_LENGTH = 200;
export const hasFullDescription = (description: string | null): boolean =>
  (description ?? "").trim().length >= MIN_FULL_DESCRIPTION_LENGTH;
export const MAX_DESCRIPTION_LENGTH = 20_000;

// PUT /api/job-listings/:id/description: "Paste full description".
export const pasteDescriptionRequest = z.object({
  description: z.string().trim().min(MIN_FULL_DESCRIPTION_LENGTH).max(MAX_DESCRIPTION_LENGTH),
});

// Why a Job Listing has no Match.
// - ready: nothing stands in the way; scoring it makes one.
// - not_enough_detail: it has no full description.
// - outside_profile: a Profile filter rules it out (`unscored.detail` says which).
// - hidden: the viewer hid it, or its company.
// - not_in_demo: a Demo Account only scores fetched Job Listings.
export const unscoredReasons = [
  "ready",
  "not_enough_detail",
  "outside_profile",
  "hidden",
  "not_in_demo",
] as const;

// What hides a Job Listing: the viewer hid it alone, or its company.
export const hiddenBys = ["job_listing", "company"] as const;
export type HiddenBy = (typeof hiddenBys)[number];

// The job details panel: a Job Listing and, when it has one, the viewer's Match explained.
export const jobDetails = jobCard.omit({ match: true, credits: true }).extend({
  description: z.string().nullable(),
  // The description is one the viewer pasted, which they may replace.
  descriptionPasted: z.boolean(),
  // Null when it isn't hidden.
  hiddenBy: z.enum(hiddenBys).nullable(),
  // Added by the viewer through "Add a job you found elsewhere".
  handAdded: z.boolean(),
  // Where it was found, when it was fetched: its page there, and when it was last listed.
  sources: z.array(z.object({ provider: z.enum(providers), url: z.string(), lastSeenAt: z.iso.datetime() })),
  // The original's page, when it was fetched: the one applied to, for an Application past Saved.
  originalUrl: z.string().nullable(),
  // When it closed: shown as "No longer listed".
  closedAt: z.iso.datetime().nullable(),
  // When the wording changed, after the viewer's Application froze the copy shown here.
  listingChangedAt: z.iso.datetime().nullable(),
  // The viewer's Application for this Job Listing, if they saved it.
  applicationId: z.string().nullable(),
  match: z
    .object({
      label: z.enum(matchLabels),
      isLoose: z.boolean(),
      // Something it was judged from has changed. Scoring it again replaces it.
      outOfDate: z.boolean(),
      summary: z.string(),
      warnings: z.array(z.enum(warningTags)),
      conflictQuote: z.string().nullable(),
      // The listing's own words about where the job is.
      locationQuote: z.string(),
      counts: z.object({ met: z.number(), partial: z.number(), notMet: z.number(), unknown: z.number() }),
      requirements: z.array(matchRequirement),
    })
    .nullable(),
  // Set exactly when match is null.
  unscored: z.object({ reason: z.enum(unscoredReasons), detail: z.string().nullable() }).nullable(),
});
export type JobDetails = z.infer<typeof jobDetails>;

// Why a Job Listing that could be scored wasn't.
// - capped: the User's monthly AI limit ("Not scored yet").
// - paused: the app's AI limit or credits have run out ("AI scoring is paused").
// - demo_used_up: this Demo Account's live Matches. demo_address_limit: its network's for the day.
// - failed: the AI gave no usable answer; trying again may work.
// - in_progress: another request is scoring it; asking again soon gets its Match.
export const scoreRefusals = [
  "capped",
  "paused",
  "demo_used_up",
  "demo_address_limit",
  "failed",
  "in_progress",
] as const;
export type ScoreRefusal = (typeof scoreRefusals)[number];

// POST /api/job-listings/:id/score: the Job Listing as it now stands, with its Match if it has one.
export const scoreResponse = z.object({
  jobListing: jobDetails,
  refusal: z.enum(scoreRefusals).nullable(),
});
export type ScoreResponse = z.infer<typeof scoreResponse>;
