import { z } from "zod";

// The services Job Listings are fetched from, as code names them and as people read them.
// The first few host companies' own boards.
export const boardProviders = ["greenhouse", "lever", "ashby"] as const;
export const providers = [...boardProviders] as const;
export type Provider = (typeof providers)[number];
export const providerNames: Record<Provider, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
};

// The most Job Listings (US or remote) kept from one board, newest first.
export const MAX_BOARD_LISTINGS = 2000;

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
      // Boards that failed in the last fetch.
      failedBoards: z.number(),
    }),
  ),
  // Watched Companies whose boards are too big: only their newest Job Listings are kept.
  cutOffCompanies: z.array(z.string()),
});
export type HowItWorksResponse = z.infer<typeof howItWorksResponse>;
