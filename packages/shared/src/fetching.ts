import { z } from "zod";

// The services Watched Companies' boards are on.
export const boardProviders = ["greenhouse"] as const;
export type BoardProvider = (typeof boardProviders)[number];
// Every service Job Listings are fetched from, as code names them and as people read them.
export const providers = [...boardProviders, "usajobs"] as const;
export type Provider = (typeof providers)[number];
export const providerNames: Record<Provider, string> = { greenhouse: "Greenhouse", usajobs: "USAJobs" };

// GET /api/fetch-status: when Job Listings were last fetched, and whether that's too long ago. Public.
export const fetchStatusResponse = z.object({
  lastFetchedAt: z.iso.datetime().nullable(),
  overdue: z.boolean(),
});
export type FetchStatusResponse = z.infer<typeof fetchStatusResponse>;

// GET /api/how-it-works: the public numbers, with no personal data.
export const howItWorksResponse = z.object({
  lastFetch: z
    .object({
      at: z.iso.datetime(),
      // The GitHub Actions run, when it was one.
      runUrl: z.string().nullable(),
    })
    .nullable(),
  overdue: z.boolean(),
  activeJobListings: z.number(),
  newToday: z.number(),
  matchesThisMonth: z.number(),
  sources: z.array(
    z.object({
      provider: z.enum(providers),
      // Watched Companies fetched from it.
      companies: z.number(),
      active: z.number(),
      newToday: z.number(),
      // Boards (for USAJobs, the whole of it) that failed in the last fetch.
      failedBoards: z.number(),
    }),
  ),
});
export type HowItWorksResponse = z.infer<typeof howItWorksResponse>;
