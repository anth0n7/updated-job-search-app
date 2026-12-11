import { z } from "zod";
import { jobListingTabs, workModes } from "./job-listings.ts";

// Caps on search criteria, checked by the server on every search and edit (the UI only mirrors them).
export const SEARCH_LIMITS = {
  name: 80,
  keywords: 200,
  place: 100,
  places: 10,
  postedWithinDays: 365,
} as const;

// The most Saved Searches a User may keep. Each is looked through whenever the Saved Searches page or
// the Jobs feed opens, and when choosing what to score. A Demo Account's limit is lower.
export const MAX_SAVED_SEARCHES = 25;

const keywords = z.string().trim().max(SEARCH_LIMITS.keywords);
const place = z.string().trim().min(1).max(SEARCH_LIMITS.place);
const postedWithinDays = z.number().int().min(1).max(SEARCH_LIMITS.postedWithinDays);

// What a search asks for. Each criterion left empty allows anything.
export const searchCriteria = z.object({
  // Commas mean "or": "junior developer, frontend".
  keywords: keywords.default(""),
  places: z.array(place).max(SEARCH_LIMITS.places).default([]),
  workModes: z.array(z.enum(workModes)).max(workModes.length).default([]),
  postedWithinDays: postedWithinDays.nullable().default(null),
});
export type SearchCriteria = z.output<typeof searchCriteria>;

export const hasCriteria = (c: SearchCriteria): boolean =>
  c.keywords !== "" || c.places.length > 0 || c.workModes.length > 0 || c.postedWithinDays !== null;

// One value or several: ?place=Remote&place=Ohio.
const listParam = <T extends z.ZodType>(item: T, max: number) =>
  z.preprocess((v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]), z.array(item).max(max));

// GET /api/job-listings: a feed tab, narrowed to a search's results by a Saved Search of the
// viewer's, or else by criteria given directly.
export const jobListingsQuery = z.object({
  tab: z.enum(jobListingTabs).default("for-you"),
  savedSearch: z.string().optional(),
  keywords: keywords.default(""),
  place: listParam(place, SEARCH_LIMITS.places),
  workMode: listParam(z.enum(workModes), workModes.length),
  postedWithin: z.coerce.number().pipe(postedWithinDays).optional(),
});
export type JobListingsQuery = z.infer<typeof jobListingsQuery>;

// POST /api/saved-searches, and PUT /api/saved-searches/:id.
export const savedSearchInput = searchCriteria
  .extend({ name: z.string().trim().min(1).max(SEARCH_LIMITS.name) })
  .refine(hasCriteria, "Fill in at least one of keywords, places, work modes, or posted within");
export type SavedSearchInput = z.output<typeof savedSearchInput>;

export const savedSearch = searchCriteria.extend({
  id: z.string(),
  name: z.string(),
  // Job Listings that fit and arrived since the viewer last opened it.
  newCount: z.number(),
  // It took too long to count (newCount is then 0), and would take too long to show.
  tooBroad: z.boolean(),
  // USAJobs had more for it than the newest 500, which are all the app fetches.
  usaJobsNewestOnly: z.boolean(),
});
export type SavedSearch = z.infer<typeof savedSearch>;

export const savedSearchesResponse = z.object({
  savedSearches: z.array(savedSearch),
  // When Job Listings were last fetched; null before the first fetch.
  lastCheckedAt: z.iso.datetime().nullable(),
});
export type SavedSearchesResponse = z.infer<typeof savedSearchesResponse>;
