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

// Watched Companies. Any User can add some each month, until the app fetches as many as it can.
export const COMPANIES_PER_MONTH = 10;
export const MAX_ACTIVE_COMPANIES = 300;
export const COMPANY_LIMITS = { query: 300, name: 100 };

// GET /api/watched-companies: the active ones, by name.
export const watchedCompaniesResponse = z.object({
  companies: z.array(z.object({ id: z.string(), companyName: z.string(), provider: z.enum(boardProviders) })),
  // How many more the viewer may add this month.
  additionsLeft: z.number(),
});
export type WatchedCompaniesResponse = z.infer<typeof watchedCompaniesResponse>;

// POST /api/watched-companies/find: looks for a company's board, by its name or a link to it.
export const findCompanyRequest = z.object({ query: z.string().trim().min(1).max(COMPANY_LIMITS.query) });
export const foundBoard = z.object({
  provider: z.enum(boardProviders),
  board: z.string(),
  companyName: z.string(),
  // Job Listings on it that the app would keep (US or remote), and the titles of a few.
  jobListings: z.number(),
  sampleTitles: z.array(z.string()),
  alreadyWatched: z.boolean(),
});
export type FoundBoard = z.infer<typeof foundBoard>;
export const findCompanyResponse = z.object({
  boards: z.array(foundBoard),
  // Why there are none: a link to a site the app can't fetch from, no board there, or no answer.
  problem: z.enum(["unsupported", "not_found", "unreachable"]).nullable(),
});
export type FindCompanyResponse = z.infer<typeof findCompanyResponse>;

// POST /api/watched-companies: adds one that was found, and fetches it.
export const addCompanyRequest = z.object({
  provider: z.enum(boardProviders),
  board: z
    .string()
    .regex(/^[\w.-]{1,100}$/)
    .regex(/\w/),
  companyName: z.string().trim().min(1).max(COMPANY_LIMITS.name),
});
export type AddCompanyRequest = z.infer<typeof addCompanyRequest>;
export const addCompanyResponse = z.object({
  companyName: z.string(),
  jobListings: z.number(),
});
export type AddCompanyResponse = z.infer<typeof addCompanyResponse>;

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
