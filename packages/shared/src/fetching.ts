import { z } from "zod";

// The services Watched Companies' boards are on.
export const boardProviders = ["greenhouse", "lever", "ashby"] as const;
export type BoardProvider = (typeof boardProviders)[number];

// The ones that each list many companies' remote Job Listings. Their terms say to credit them by name
// wherever a Job Listing of theirs is shown, with a link to its page there that search engines may
// follow (no "nofollow"), and not to use Remote OK's logo. From their API answers, read 2026-12-11.
export const remoteProviders = ["remotive", "remoteok"] as const;
export type RemoteProvider = (typeof remoteProviders)[number];
export const remoteProviderSites: Record<RemoteProvider, string> = {
  remotive: "https://remotive.com",
  remoteok: "https://remoteok.com",
};

// Every service Job Listings are fetched from, as code names them and as people read them.
export const providers = [...boardProviders, ...remoteProviders, "usajobs"] as const;
export type Provider = (typeof providers)[number];
export const providerNames: Record<Provider, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  remotive: "Remotive",
  // Its terms ask for this name.
  remoteok: "Remote OK",
  usajobs: "USAJobs",
};

export const needsCredit = (provider: Provider): provider is RemoteProvider =>
  remoteProviders.some((remote) => remote === provider);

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
      // Boards (for USAJobs, the whole of it) that failed in the last fetch.
      failedBoards: z.number(),
    }),
  ),
  // Watched Companies whose boards are too big: only their newest Job Listings are kept.
  cutOffCompanies: z.array(z.string()),
});
export type HowItWorksResponse = z.infer<typeof howItWorksResponse>;
