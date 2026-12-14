import {
  aiUsageThisMonth,
  createAiGateway,
  pasteDescription,
  scoreJobListing,
  SearchTooBroadError,
  type AnthropicClients,
  claimDemoCreation,
  copyDemoSeed,
  REAL_DEMO_SEED,
  type DemoSeed,
  createLogger,
  addFoundElsewhere,
  getPreferences,
  jobListingsWaiting,
  letsMoreThrough,
  scoreNewestRightAway,
  addWatchedCompany,
  findCompanyBoards,
  listWatchedCompanies,
  LOOKUPS_PER_HOUR,
  type AddCompanyRefusal,
  addNote,
  addStageChange,
  deleteAccount,
  deleteUserAccount,
  deleteApplication,
  deleteNote,
  editNote,
  editStageChange,
  addFact,
  deleteFact,
  editFact,
  fetchStatus,
  howItWorksStats,
  getApplication,
  getProfile,
  hasProfile,
  hideCompany,
  hideJobListing,
  listHidden,
  unhideCompany,
  unhideJobListing,
  savePreferences,
  setUpProfile,
  type ProfileResult,
  getJobDetails,
  recheckWhenOpened,
  createSavedSearch,
  deleteSavedSearch,
  editSavedSearch,
  listSavedSearches,
  savedSearchCriteria,
  viewSavedSearch,
  listJobsFeed,
  listApplications,
  liveMatchesLeft,
  resetDemoAccount,
  saveApplication,
  setResumeSent,
  addResumeFile,
  addResumeText,
  choosePrimaryResume,
  deleteResume,
  listProfileChanges,
  updateProfileFromResume,
  listResumes,
  parseResume,
  readResumeFile,
  type AddResumeResult,
  type ResumeEditResult,
  type ResumeFiles,
  type EditResult,
  type Clock,
  type Database,
  type HttpFetcher,
  type Logger,
  type Viewer,
} from "@ardua/core";
import {
  acceptChangesRequest,
  addCompanyRequest,
  findCompanyRequest,
  COMPANIES_PER_MONTH,
  addElsewhereRequest,
  addNoteRequest,
  addStageChangeRequest,
  editNoteRequest,
  editStageChangeRequest,
  factInputs,
  factKinds,
  hasCriteria,
  hideCompanyRequest,
  jobListingsQuery,
  savedSearchInput,
  pasteDescriptionRequest,
  preferencesInput,
  MAX_RESUME_BYTES,
  MAX_RESUMES,
  MAX_SAVED_SEARCHES,
  pasteResumeRequest,
  RESUME_TOO_BIG,
  UNREADABLE_RESUME,
  type ParseResumeResponse,
  type ProfileChangesResponse,
  type Resume,
  type ResumesResponse,
  setupProfileRequest,
  type FactKind,
  type HiddenResponse,
  type HidingResponse,
  type ParsedFact,
  type ProfileResponse,
  saveApplicationRequest,
  updateApplicationRequest,
  LIVE_MATCHES_PER_DEMO,
  type AiUsageResponse,
  type SavedSearch,
  type SavedSearchesResponse,
  type ScoreResponse,
  type ScoringResponse,
  type SearchCriteria,
  type AddCompanyResponse,
  type ApplicationsResponse,
  type FindCompanyResponse,
  type JobDetails,
  type WatchedCompaniesResponse,
  type DeleteApplicationResponse,
  type DemoStatusResponse,
  type SignInError,
  type DeleteAccountResponse,
  type SignOutResponse,
  type StartDemoResponse,
  type ViewerResponse,
} from "@ardua/shared";
import type { z } from "zod";
import express, { type ErrorRequestHandler, type RequestHandler, type Response } from "express";
import { fromNodeHeaders } from "better-auth/node";
import { ACCOUNT_DISABLED, authenticate, createAuth, INVITE_ONLY, type GoogleClient } from "./auth.ts";
import { clientAddress, createAddressHasher } from "./client-address.ts";

const REFUSALS = {
  signed_out: { error: "Sign in or try the demo" },
  demo_expired: { error: "This demo has ended", code: "demo_expired" },
} as const;

const CREATION_REFUSALS = {
  address_limit: { error: "Too many demos from your network. Try again in an hour.", code: "demo_ip_limit" },
  full: { error: "The demo is full right now. Try again later.", code: "demo_full" },
} as const;

const DEMO_LIMIT_REFUSAL = {
  error: "Demo Accounts can't add more of these. Reset the demo to start over.",
  code: "demo_limit",
} as const;

const PROFILE_REFUSALS = {
  no_profile: { status: 409, body: { error: "Finish setting up your Profile first", code: "no_profile" } },
  already_set_up: { status: 409, body: { error: "Your Profile is already set up", code: "already_set_up" } },
  not_found: { status: 404, body: { error: "Not found" } },
  resume_not_found: { status: 400, body: { error: "Resume not found" } },
  limit: { status: 422, body: { error: "You can't add more of these", code: "profile_limit" } },
  not_read: { status: 409, body: { error: "We haven't read this Resume yet" } },
  already_used: { status: 409, body: { error: "Your Profile was already updated from this Resume" } },
  not_in_demo: { status: 403, body: { error: "Demo Accounts can't change their Resume" } },
} as const;

const RESUME_NOT_FOUND = { error: "Resume not found" };

const RESUME_EDIT_REFUSALS = {
  not_in_demo: { status: 403, body: { error: "Demo Accounts can't change their Resume" } },
  not_found: { status: 404, body: RESUME_NOT_FOUND },
  choose_primary: {
    status: 409,
    body: { error: "Choose another Primary Resume first", code: "choose_primary" },
  },
} as const;

const RESUME_REFUSALS = {
  not_in_demo: { status: 403, body: { error: "Demo Accounts can't add a Resume" } },
  too_big: { status: 413, body: { error: RESUME_TOO_BIG } },
  wrong_type: {
    status: 415,
    body: { error: "That isn't a PDF or Word (DOCX) file. Upload one of those, or paste the text." },
  },
  unreadable: { status: 422, body: { error: UNREADABLE_RESUME } },
  too_short: { status: 422, body: { error: "That's too short to be a Resume. Paste all of its text." } },
  too_long: { status: 422, body: { error: "That's too long. A Resume can be up to 20,000 characters." } },
  too_many: {
    status: 422,
    body: { error: `You can keep up to ${MAX_RESUMES} Resumes. Delete one to add another.` },
  },
  no_storage: {
    status: 503,
    body: {
      error: "Uploading files isn't set up here yet. Paste the text instead.",
      code: "no_file_storage",
    },
  },
} as const;

// Requests that may be bigger than the rest: a pasted Resume, and a whole Profile with its quotes.
const BIG_REQUESTS = ["/resumes/text", "/profile"];

const APPLICATION_NOT_FOUND = { error: "Application not found" };

const JOB_LISTING_NOT_FOUND = { error: "Job Listing not found" };

const SAVED_SEARCH_NOT_FOUND = { error: "Saved Search not found" };
const SAVED_SEARCH_LIMIT = {
  error: `You can keep up to ${MAX_SAVED_SEARCHES} Saved Searches. Delete one to save another.`,
  code: "saved_search_limit",
} as const;
const SEARCH_TOO_BROAD = { error: "This search is too broad. Try fewer or simpler words." };

const COMPANY_REFUSALS: Record<AddCompanyRefusal, { status: number; body: { error: string } }> = {
  not_in_demo: { status: 403, body: { error: "Demo Accounts can't add Watched Companies" } },
  monthly_limit: {
    status: 422,
    body: { error: `You can add ${COMPANIES_PER_MONTH} Watched Companies a month. Add more next month.` },
  },
  full: { status: 422, body: { error: "Ardua can't watch any more companies right now." } },
  too_many_lookups: {
    status: 429,
    body: { error: `You've looked up ${LOOKUPS_PER_HOUR} companies in the last hour. Try again later.` },
  },
  unavailable: {
    status: 503,
    body: { error: "Couldn't reach that company's Job Listings. Try again in a few minutes." },
  },
};

const PASTE_REFUSALS = {
  not_found: { status: 404, body: JOB_LISTING_NOT_FOUND },
  not_in_demo: { status: 403, body: { error: "Demo Accounts can't paste a description" } },
  has_description: { status: 409, body: { error: "This Job Listing already has a full description" } },
} as const;

const EDIT_REFUSALS = {
  not_found: { status: 404, body: APPLICATION_NOT_FOUND },
  resume_not_found: { status: 400, body: { error: "Resume not found" } },
  limit: { status: 422, body: DEMO_LIMIT_REFUSAL },
  future_date: { status: 400, body: { error: "A Stage change can't be dated in the future" } },
} as const;

// Parses a request body, or answers 400 and returns null.
function parse<T>(schema: z.ZodType<T>, body: unknown, res: Response): T | null {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    res.status(400).json({ error: "Invalid request", issues: result.error.issues });
    return null;
  }
  return result.data;
}

// A file name sent URL-encoded.
function decodeFileName(header = ""): string {
  try {
    return decodeURIComponent(header);
  } catch {
    return "";
  }
}

// The account a route behind requireViewer acts for.
function viewerOf(res: Response): Viewer {
  return res.locals.viewer as Viewer;
}

export interface AppDeps {
  db: Database;
  clock: Clock;
  // Signs session cookies (BETTER_AUTH_SECRET).
  authSecret: string;
  // Google sign-in's OAuth client; null hides Google sign-in (pull-request previews).
  google?: GoogleClient | null;
  // Anthropic, for scoring Matches; null (no key) shows "AI scoring is paused".
  anthropic?: AnthropicClients | null;
  // Where uploaded Resume files are kept; null (no store) refuses uploads.
  resumeFiles?: ResumeFiles | null;
  // Reaches Job Sources, to re-check a Job Listing being opened; null never does.
  jobSourceFetcher?: HttpFetcher | null;
  // What new Demo Accounts are seeded with: the real snapshot unless a test needs the fictional set.
  demoSeed?: DemoSeed;
  // Keeps the server running until this is done, after it has answered. Null skips such work.
  runAfter?: ((work: Promise<void>) => void) | null;
  logger?: Logger;
}

// Passes on cookies Better Auth set: a session, a cleared one, or sign-in state.
function sendCookies(res: Response, cookies: string[]) {
  for (const cookie of cookies) res.append("Set-Cookie", cookie);
}

// Where the browser goes after Google sends it back. Better Auth redirects refusals to the
// landing page with the reason in the query string; this moves it into the fragment, so the
// visitor's email address never reaches a request log.
export function signInRedirect(location: string): string {
  const url = new URL(location, "http://localhost");
  const error = url.searchParams.get("error");
  if (!error) return location;
  const known: SignInError[] = [INVITE_ONLY, ACCOUNT_DISABLED];
  const reason: SignInError = known.find((k) => k === error) ?? "failed";
  const fragment = new URLSearchParams({ "sign-in-error": reason });
  const email = url.searchParams.get("error_description");
  if (reason === INVITE_ONLY && email) fragment.set("email", email);
  return `/#${fragment.toString()}`;
}

export function createApp({
  db,
  clock,
  authSecret,
  google = null,
  anthropic = null,
  resumeFiles = null,
  jobSourceFetcher = null,
  runAfter = null,
  logger = createLogger(),
  demoSeed = REAL_DEMO_SEED,
}: AppDeps) {
  const auth = createAuth({ db, clock, secret: authSecret, google });
  const ai = createAiGateway({ db, clock, clients: anthropic, logger });
  const hashAddress = createAddressHasher(authSecret);
  const app = express();
  app.disable("x-powered-by");

  const api = express.Router();
  const json = express.json({ limit: "64kb" });
  const bigJson = express.json({ limit: "256kb" });
  api.use((req, res, next) => (BIG_REQUESTS.includes(req.path) ? bigJson : json)(req, res, next));

  // What's looked for, or judged from, has changed: the newest Job Listings are scored without
  // waiting for a batch. The answer doesn't wait for them.
  const scoreRightAway = (viewer: Viewer) => {
    if (viewer.kind === "demo") return;
    runAfter?.(
      scoreNewestRightAway({ db, ai, clock, logger }, viewer).catch((err: unknown) => {
        logger.error("right_away_scoring_failed", err);
      }),
    );
  };

  // Personal routes: refuses requests without a signed-in account or from an expired Demo Account.
  const requireViewer: RequestHandler = async (req, res, next) => {
    const { viewer, refusal, setCookies } = await authenticate(auth, req.headers, clock.now());
    sendCookies(res, setCookies);
    if (refusal) {
      res.status(401).json(REFUSALS[refusal]);
      return;
    }
    res.locals.viewer = viewer;
    next();
  };

  api.get("/session", async (req, res) => {
    const { viewer, setCookies } = await authenticate(auth, req.headers, clock.now());
    sendCookies(res, setCookies);
    const body: ViewerResponse = {
      viewer: viewer
        ? {
            name: viewer.name,
            kind: viewer.kind,
            expiresAt: viewer.expiresAt?.toISOString() ?? null,
            hasProfile: await hasProfile(db, viewer.userId),
          }
        : null,
      signInWithGoogle: google !== null,
    };
    res.json(body);
  });

  // Try the demo: a new anonymous Demo Account with its own copy of the sample data.
  // A browser already in a live Demo Account resumes it instead.
  api.post("/demo", async (req, res) => {
    const { viewer: current } = await authenticate(auth, req.headers, clock.now());
    if (current?.kind === "demo") {
      const body: StartDemoResponse = { resumed: true, expiresAt: current.expiresAt!.toISOString() };
      res.json(body);
      return;
    }

    const claim = await claimDemoCreation(db, hashAddress(clientAddress(req)), clock.now());
    if (claim !== "allowed") {
      res.status(429).json(CREATION_REFUSALS[claim]);
      return;
    }

    // No cookie is passed on, so Better Auth always makes a new anonymous user.
    const { headers, response } = await auth.api.signInAnonymous({
      headers: new Headers(),
      returnHeaders: true,
    });
    const user = response.user as typeof response.user & { expiresAt: Date };
    try {
      await copyDemoSeed(db, user.id, clock.now(), demoSeed);
    } catch (err) {
      await deleteAccount(db, user.id);
      throw err;
    }
    sendCookies(res, headers.getSetCookie());
    const body: StartDemoResponse = { resumed: false, expiresAt: new Date(user.expiresAt).toISOString() };
    res.status(201).json(body);
  });

  // Google sign-in -------------------------------------------------------------

  // Starts Google sign-in. The browser posts a plain form here and follows the redirect to
  // Google's sign-in page, carrying the state cookie Better Auth checks when Google sends it
  // back. From a Demo Account, signing in deletes the demo (Better Auth's anonymous plugin),
  // carrying nothing over.
  api.post("/sign-in/google", async (req, res) => {
    if (!google) {
      res.status(404).json({ error: "Google sign-in is off here" });
      return;
    }
    const { headers, response } = await auth.api.signInSocial({
      body: { provider: "google", callbackURL: "/jobs", errorCallbackURL: "/" },
      headers: fromNodeHeaders(req.headers),
      returnHeaders: true,
    });
    sendCookies(res, headers.getSetCookie());
    res.redirect(303, response.url!);
  });

  // Google sends the browser back here. Better Auth checks the state, exchanges the code,
  // and makes the account (if invited) and its session.
  api.get("/auth/callback/google", async (req, res) => {
    const url = new URL(req.originalUrl, `${req.protocol}://${req.get("host")}`);
    const response = await auth.handler(new Request(url, { headers: fromNodeHeaders(req.headers) }));
    sendCookies(res, response.headers.getSetCookie());
    const location = response.headers.get("location");
    if (!location) {
      res.status(response.status).end();
      return;
    }
    res.redirect(302, signInRedirect(location));
  });

  // Sign out: ends the session at once (it's deleted) and clears the cookie. A Demo Account
  // signing out leaves the demo to expire.
  api.post("/sign-out", async (req, res) => {
    const { headers } = await auth.api.signOut({
      headers: fromNodeHeaders(req.headers),
      returnHeaders: true,
    });
    sendCookies(res, headers.getSetCookie());
    const body: SignOutResponse = { signedOut: true };
    res.json(body);
  });

  // Delete account: everything personal in it, for good. Its sessions go with it, so signing out is
  // only to clear this browser's cookie.
  api.delete("/account", requireViewer, async (req, res) => {
    const deleted = await deleteUserAccount({ db, clock, files: resumeFiles }, viewerOf(res));
    if (!deleted.ok) {
      res.status(403).json({ error: "Demo Accounts are deleted automatically" });
      return;
    }
    const { headers } = await auth.api.signOut({
      headers: fromNodeHeaders(req.headers),
      returnHeaders: true,
    });
    sendCookies(res, headers.getSetCookie());
    const body: DeleteAccountResponse = { deleted: true };
    res.json(body);
  });

  // Demo-only routes, after requireViewer.
  const requireDemo: RequestHandler = (_req, res, next) => {
    if (viewerOf(res).kind !== "demo") {
      res.status(403).json({ error: "Only for Demo Accounts" });
      return;
    }
    next();
  };

  const sendDemoStatus = async (res: Response) => {
    const viewer = viewerOf(res);
    const body: DemoStatusResponse = {
      expiresAt: viewer.expiresAt!.toISOString(),
      liveMatchesLeft: await liveMatchesLeft(db, viewer.userId),
      liveMatchesPerDemo: LIVE_MATCHES_PER_DEMO,
    };
    res.json(body);
  };

  api.get("/demo", requireViewer, requireDemo, async (_req, res) => {
    await sendDemoStatus(res);
  });

  api.post("/demo/reset", requireViewer, requireDemo, async (_req, res) => {
    await resetDemoAccount(db, viewerOf(res), demoSeed);
    await sendDemoStatus(res);
  });

  api.get("/job-listings", requireViewer, async (req, res) => {
    const query = jobListingsQuery.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid query", issues: query.error.issues });
      return;
    }
    const { tab, savedSearch, keywords, place, workMode, postedWithin } = query.data;
    const given = { keywords, places: place, workModes: workMode, postedWithinDays: postedWithin ?? null };
    let criteria: SearchCriteria | null = hasCriteria(given) ? given : null;
    if (savedSearch !== undefined) {
      criteria = await savedSearchCriteria(db, viewerOf(res), savedSearch);
      if (!criteria) {
        res.status(404).json(SAVED_SEARCH_NOT_FOUND);
        return;
      }
    }
    res.json(await listJobsFeed(db, viewerOf(res), tab, clock.now(), criteria));
  });

  api.get("/scoring", requireViewer, async (_req, res) => {
    const viewer = viewerOf(res);
    const body: ScoringResponse = {
      waiting: await jobListingsWaiting(db, viewer, clock.now()),
      standing: await ai.standing(viewer),
    };
    res.json(body);
  });

  api.get("/job-listings/:id", requireViewer, async (req, res) => {
    // One path segment, so always a string.
    const id = String(req.params.id);
    const details = await getJobDetails(db, viewerOf(res), id);
    if (!details) {
      res.status(404).json(JOB_LISTING_NOT_FOUND);
      return;
    }
    const rechecked =
      jobSourceFetcher !== null &&
      (await recheckWhenOpened({ db, clock, fetcher: jobSourceFetcher, logger }, viewerOf(res), details));
    if (!rechecked) {
      res.json(details);
      return;
    }
    // Gone now only if the re-check has just closed it. This viewer had it when they asked, so it's
    // shown, as closed.
    const body: JobDetails = (await getJobDetails(db, viewerOf(res), id)) ?? {
      ...details,
      closedAt: clock.now().toISOString(),
    };
    res.json(body);
  });

  // Opening an unscored Job Listing, or a visitor's Score this job. Being unable to score is an
  // ordinary answer, with the reason.
  api.post("/job-listings/:id/score", requireViewer, async (req, res) => {
    const ipHash = hashAddress(clientAddress(req));
    const scored = await scoreJobListing({ db, ai, clock }, viewerOf(res), String(req.params.id), ipHash);
    if (!scored.ok) {
      if (scored.refusal === "not_found") res.status(404).json(JOB_LISTING_NOT_FOUND);
      else res.status(PROFILE_REFUSALS.no_profile.status).json(PROFILE_REFUSALS.no_profile.body);
      return;
    }
    const body: ScoreResponse = { jobListing: scored.jobListing, refusal: scored.refusal };
    res.json(body);
  });

  api.put("/job-listings/:id/description", requireViewer, async (req, res) => {
    const input = parse(pasteDescriptionRequest, req.body, res);
    if (!input) return;
    const pasted = await pasteDescription(
      db,
      viewerOf(res),
      String(req.params.id),
      input.description,
      clock.now(),
    );
    if (pasted.ok) res.json(pasted.jobListing);
    else res.status(PASTE_REFUSALS[pasted.refusal].status).json(PASTE_REFUSALS[pasted.refusal].body);
  });

  // Public: the numbers on How it works, and whether the last fetch is too long ago. Vercel keeps an
  // answer for a minute, so visitors can't keep the database busy.
  const PUBLIC_FOR_A_MINUTE = "public, max-age=0, s-maxage=60";
  api.get("/how-it-works", async (_req, res) => {
    res.set("Cache-Control", PUBLIC_FOR_A_MINUTE).json(await howItWorksStats(db, clock.now()));
  });

  api.get("/fetch-status", async (_req, res) => {
    res.set("Cache-Control", PUBLIC_FOR_A_MINUTE).json(await fetchStatus(db, clock.now()));
  });

  // Hiding --------------------------------------------------------------------

  // Answers after hiding or undoing it, or 404 when there was nothing the viewer could do it to.
  const sendHiding = (res: Response, done: boolean, hidden: boolean) => {
    if (!done) {
      res.status(404).json({ error: "Not found" });
      return;
    }
    const body: HidingResponse = { hidden };
    res.json(body);
  };

  api.put("/job-listings/:id/hidden", requireViewer, async (req, res) => {
    sendHiding(res, await hideJobListing(db, viewerOf(res), String(req.params.id), clock.now()), true);
  });

  api.delete("/job-listings/:id/hidden", requireViewer, async (req, res) => {
    sendHiding(res, await unhideJobListing(db, viewerOf(res), String(req.params.id)), false);
  });

  api.get("/hidden", requireViewer, async (_req, res) => {
    const body: HiddenResponse = await listHidden(db, viewerOf(res));
    res.json(body);
  });

  api.post("/hidden-companies", requireViewer, async (req, res) => {
    const input = parse(hideCompanyRequest, req.body, res);
    if (!input) return;
    const company = await hideCompany(db, viewerOf(res), input.jobListingId, clock.now());
    if (company) res.status(201).json(company);
    else res.status(404).json(JOB_LISTING_NOT_FOUND);
  });

  api.delete("/hidden-companies/:id", requireViewer, async (req, res) => {
    sendHiding(res, await unhideCompany(db, viewerOf(res), String(req.params.id)), false);
  });

  api.get("/ai-usage", requireViewer, async (_req, res) => {
    const usage = await aiUsageThisMonth(db, viewerOf(res).userId, clock.now());
    const body: AiUsageResponse = { ...usage, resetsAt: usage.resetsAt.toISOString() };
    res.json(body);
  });

  // Watched Companies ---------------------------------------------------------

  const companyDeps = { db, clock, fetcher: jobSourceFetcher };
  const refuseCompany = (res: Response, refusal: AddCompanyRefusal) => {
    res.status(COMPANY_REFUSALS[refusal].status).json(COMPANY_REFUSALS[refusal].body);
  };

  api.get("/watched-companies", requireViewer, async (_req, res) => {
    const body: WatchedCompaniesResponse = await listWatchedCompanies(db, viewerOf(res), clock.now());
    res.json(body);
  });

  // What a company's name or link leads to, to confirm before adding. Finding nothing is an ordinary
  // answer.
  api.post("/watched-companies/find", requireViewer, async (req, res) => {
    const input = parse(findCompanyRequest, req.body, res);
    if (!input) return;
    const found = await findCompanyBoards(companyDeps, viewerOf(res), input.query);
    // What was typed stays out of the log: it can be anything.
    if (!found.ok) {
      logger.info("company_find", { outcome: found.refusal });
      refuseCompany(res, found.refusal);
      return;
    }
    logger.info("company_find", {
      outcome: found.problem ?? "found",
      providers: found.boards.map((b) => b.provider),
      unreachable: found.unreachable,
    });
    const body: FindCompanyResponse = { boards: found.boards, problem: found.problem };
    res.json(body);
  });

  api.post("/watched-companies", requireViewer, async (req, res) => {
    const input = parse(addCompanyRequest, req.body, res);
    if (!input) return;
    const added = await addWatchedCompany(companyDeps, viewerOf(res), input);
    logger.info("company_add", { outcome: added.ok ? "added" : added.refusal, provider: input.provider });
    if (!added.ok) {
      refuseCompany(res, added.refusal);
      return;
    }
    const body: AddCompanyResponse = { companyName: added.companyName, jobListings: added.jobListings };
    res.status(201).json(body);
  });

  // Saved Searches ------------------------------------------------------------

  api.get("/saved-searches", requireViewer, async (_req, res) => {
    const { savedSearches, lastCheckedAt } = await listSavedSearches(db, viewerOf(res), clock.now());
    const body: SavedSearchesResponse = {
      savedSearches,
      lastCheckedAt: lastCheckedAt?.toISOString() ?? null,
    };
    res.json(body);
  });

  api.post("/saved-searches", requireViewer, async (req, res) => {
    const input = parse(savedSearchInput, req.body, res);
    if (!input) return;
    const created = await createSavedSearch(db, viewerOf(res), input, clock.now());
    if (created === "demo_limit" || created === "limit") {
      res.status(422).json(created === "demo_limit" ? DEMO_LIMIT_REFUSAL : SAVED_SEARCH_LIMIT);
      return;
    }
    res.status(201).json(created);
    scoreRightAway(viewerOf(res));
  });

  // Answers with the Saved Search, or 404 when it isn't the viewer's.
  const sendSavedSearch = (res: Response, savedSearch: SavedSearch | null) => {
    if (savedSearch) res.json(savedSearch);
    else res.status(404).json(SAVED_SEARCH_NOT_FOUND);
  };

  api.put("/saved-searches/:id", requireViewer, async (req, res) => {
    const input = parse(savedSearchInput, req.body, res);
    if (!input) return;
    const edited = await editSavedSearch(db, viewerOf(res), String(req.params.id), input, clock.now());
    sendSavedSearch(res, edited);
    if (edited) scoreRightAway(viewerOf(res));
  });

  // Opening a Saved Search: answers with how many are new since the last visit, which this one
  // now is.
  api.post("/saved-searches/:id/view", requireViewer, async (req, res) => {
    sendSavedSearch(res, await viewSavedSearch(db, viewerOf(res), String(req.params.id), clock.now()));
  });

  api.delete("/saved-searches/:id", requireViewer, async (req, res) => {
    const deleted = await deleteSavedSearch(db, viewerOf(res), String(req.params.id));
    if (deleted) res.json({ deleted: true });
    else res.status(404).json(SAVED_SEARCH_NOT_FOUND);
  });

  // Applications --------------------------------------------------------------

  // Answers with the Application after an edit, or why the edit was refused.
  const sendEdited = (res: Response, result: EditResult, status = 200) => {
    if (result.ok) res.status(status).json(result.application);
    else res.status(EDIT_REFUSALS[result.refusal].status).json(EDIT_REFUSALS[result.refusal].body);
  };
  const dateOf = (at: string | undefined) => (at ? new Date(at) : undefined);

  api.post("/applications", requireViewer, async (req, res) => {
    const input = parse(saveApplicationRequest, req.body, res);
    if (!input) return;
    const saved = await saveApplication(db, viewerOf(res), input.jobListingId, clock.now());
    if (!saved.ok && saved.refusal === "not_found") {
      res.status(404).json(JOB_LISTING_NOT_FOUND);
      return;
    }
    sendEdited(res, saved, saved.created ? 201 : 200);
  });

  api.get("/applications", requireViewer, async (_req, res) => {
    const body: ApplicationsResponse = { applications: await listApplications(db, viewerOf(res)) };
    res.json(body);
  });

  api.post("/applications/elsewhere", requireViewer, async (req, res) => {
    const input = parse(addElsewhereRequest, req.body, res);
    if (!input) return;
    sendEdited(res, await addFoundElsewhere(db, viewerOf(res), input, clock.now()), 201);
  });

  api.delete("/applications/:id", requireViewer, async (req, res) => {
    const deleted = await deleteApplication(db, viewerOf(res), String(req.params.id));
    if (!deleted) {
      res.status(404).json(APPLICATION_NOT_FOUND);
      return;
    }
    const body: DeleteApplicationResponse = deleted;
    res.json(body);
  });

  api.get("/applications/:id", requireViewer, async (req, res) => {
    const application = await getApplication(db, viewerOf(res), String(req.params.id));
    if (!application) {
      res.status(404).json(APPLICATION_NOT_FOUND);
      return;
    }
    res.json(application);
  });

  api.post("/applications/:id/stage-changes", requireViewer, async (req, res) => {
    const input = parse(addStageChangeRequest, req.body, res);
    if (!input) return;
    const change = { stage: input.stage, at: dateOf(input.at) };
    sendEdited(res, await addStageChange(db, viewerOf(res), String(req.params.id), change, clock.now()), 201);
  });

  api.patch("/applications/:id/stage-changes/:changeId", requireViewer, async (req, res) => {
    const input = parse(editStageChangeRequest, req.body, res);
    if (!input) return;
    const edit = { stage: input.stage, at: dateOf(input.at) };
    const { id, changeId } = req.params;
    sendEdited(
      res,
      await editStageChange(db, viewerOf(res), String(id), String(changeId), edit, clock.now()),
    );
  });

  api.patch("/applications/:id", requireViewer, async (req, res) => {
    const input = parse(updateApplicationRequest, req.body, res);
    if (!input) return;
    sendEdited(
      res,
      await setResumeSent(db, viewerOf(res), String(req.params.id), input.resumeSentId, clock.now()),
    );
  });

  api.post("/applications/:id/notes", requireViewer, async (req, res) => {
    const input = parse(addNoteRequest, req.body, res);
    if (!input) return;
    const note = { body: input.body, at: dateOf(input.at) };
    sendEdited(res, await addNote(db, viewerOf(res), String(req.params.id), note, clock.now()), 201);
  });

  api.patch("/applications/:id/notes/:noteId", requireViewer, async (req, res) => {
    const input = parse(editNoteRequest, req.body, res);
    if (!input) return;
    const edit = { body: input.body, at: dateOf(input.at) };
    const { id, noteId } = req.params;
    sendEdited(res, await editNote(db, viewerOf(res), String(id), String(noteId), edit, clock.now()));
  });

  api.delete("/applications/:id/notes/:noteId", requireViewer, async (req, res) => {
    const { id, noteId } = req.params;
    sendEdited(res, await deleteNote(db, viewerOf(res), String(id), String(noteId), clock.now()));
  });

  // Resumes -------------------------------------------------------------------

  const sendAdded = (res: Response, result: AddResumeResult) => {
    if (result.ok) {
      res.status(201).json(result.resume);
      if (result.resume.isPrimary) scoreRightAway(viewerOf(res));
    } else res.status(RESUME_REFUSALS[result.refusal].status).json(RESUME_REFUSALS[result.refusal].body);
  };

  // Demo Accounts are refused before anything they send is read.
  const refuseDemo: RequestHandler = (_req, res, next) => {
    if (viewerOf(res).kind === "demo") sendAdded(res, { ok: false, refusal: "not_in_demo" });
    else next();
  };
  const readFile = express.raw({ type: "application/octet-stream", limit: MAX_RESUME_BYTES, inflate: false });
  const resumeFile: RequestHandler = (req, res, next) =>
    readFile(req, res, (err?: unknown) => {
      const tooBig = (err as { type?: string } | undefined)?.type === "entity.too.large";
      if (tooBig) sendAdded(res, { ok: false, refusal: "too_big" });
      else next(err);
    });

  // A file, as the request's body. Its name is in a header, not the address, so it's never in a log.
  api.post("/resumes/file", requireViewer, refuseDemo, resumeFile, async (req, res) => {
    if (!Buffer.isBuffer(req.body)) {
      res.status(400).json({ error: "Invalid request" });
      return;
    }
    const upload = { fileName: decodeFileName(req.get("X-File-Name")), bytes: req.body };
    sendAdded(res, await addResumeFile({ db, clock, files: resumeFiles }, viewerOf(res), upload));
  });

  api.post("/resumes/text", requireViewer, refuseDemo, async (req, res) => {
    const input = parse(pasteResumeRequest, req.body, res);
    if (!input) return;
    sendAdded(res, await addResumeText({ db, clock }, viewerOf(res), input.text));
  });

  api.get("/resumes", requireViewer, async (_req, res) => {
    const body: ResumesResponse = { resumes: await listResumes(db, viewerOf(res)) };
    res.json(body);
  });

  // The file as it was uploaded, always as a download: a browser never opens it as a page.
  api.get("/resumes/:id/file", requireViewer, async (req, res) => {
    const file = await readResumeFile({ db, files: resumeFiles }, viewerOf(res), String(req.params.id));
    if (!file) {
      res.status(404).json(RESUME_NOT_FOUND);
      return;
    }
    res.attachment(file.fileName).type(file.fileType);
    res.set({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    res.send(file.bytes);
  });

  // Has the AI read a Resume. Being unable to is an ordinary answer, with the reason.
  api.post("/resumes/:id/parse", requireViewer, refuseDemo, async (req, res) => {
    const read = await parseResume({ db, ai, clock }, viewerOf(res), String(req.params.id));
    if (!read.ok) {
      res.status(404).json(RESUME_NOT_FOUND);
      return;
    }
    const body: ParseResumeResponse = { parse: read.parse, refusal: read.refusal };
    res.json(body);
  });

  const sendResumes = (res: Response, result: ResumeEditResult) => {
    if (result.ok) {
      const body: ResumesResponse = { resumes: result.resumes };
      res.json(body);
    } else
      res.status(RESUME_EDIT_REFUSALS[result.refusal].status).json(RESUME_EDIT_REFUSALS[result.refusal].body);
  };

  api.put("/resumes/:id/primary", requireViewer, async (req, res) => {
    const chosen = await choosePrimaryResume(db, viewerOf(res), String(req.params.id));
    sendResumes(res, chosen);
    if (chosen.ok) scoreRightAway(viewerOf(res));
  });

  api.delete("/resumes/:id", requireViewer, async (req, res) => {
    const { newPrimary } = req.query;
    const primaryOf = (resumes: Resume[]) => resumes.find((r) => r.isPrimary)?.id;
    const before = primaryOf(await listResumes(db, viewerOf(res)));
    const deleted = await deleteResume(
      { db, clock, files: resumeFiles },
      viewerOf(res),
      String(req.params.id),
      typeof newPrimary === "string" ? newPrimary : null,
    );
    sendResumes(res, deleted);
    if (deleted.ok && primaryOf(deleted.resumes) !== before) scoreRightAway(viewerOf(res));
  });

  // Updating the Profile from a later Resume, once: what it would change, then the ones ticked.
  api.get("/resumes/:id/profile-changes", requireViewer, async (req, res) => {
    const found = await listProfileChanges(db, viewerOf(res), String(req.params.id), clock.now());
    if (!found.ok) {
      res.status(PROFILE_REFUSALS[found.refusal].status).json(PROFILE_REFUSALS[found.refusal].body);
      return;
    }
    const body: ProfileChangesResponse = { changes: found.changes };
    res.json(body);
  });

  api.post("/resumes/:id/profile-changes", requireViewer, async (req, res) => {
    const input = parse(acceptChangesRequest, req.body, res);
    if (!input) return;
    const viewer = viewerOf(res);
    sendProfile(
      res,
      await updateProfileFromResume(db, viewer, String(req.params.id), input.accept, clock.now()),
    );
  });

  // Profile -------------------------------------------------------------------

  // Answers with the Profile after an edit, or why the edit was refused.
  const sendProfile = (res: Response, result: ProfileResult, status = 200) => {
    if (result.ok) res.status(status).json(result.profile);
    else res.status(PROFILE_REFUSALS[result.refusal].status).json(PROFILE_REFUSALS[result.refusal].body);
  };
  // The kind of fact named in the path, or null (answered 404).
  const factKindOf = (kind: string, res: Response): FactKind | null => {
    const found = factKinds.find((k) => k === kind);
    if (!found) res.status(404).json({ error: "Not found" });
    return found ?? null;
  };

  api.get("/profile", requireViewer, async (_req, res) => {
    const body: ProfileResponse = { profile: await getProfile(db, viewerOf(res), clock.now()) };
    res.json(body);
  });

  // Setup's Save Profile.
  api.post("/profile", requireViewer, async (req, res) => {
    const input = parse(setupProfileRequest, req.body, res);
    if (!input) return;
    const setUp = await setUpProfile(db, viewerOf(res), input, clock.now());
    sendProfile(res, setUp, 201);
    if (setUp.ok) scoreRightAway(viewerOf(res));
  });

  api.put("/profile/preferences", requireViewer, async (req, res) => {
    const input = parse(preferencesInput, req.body, res);
    if (!input) return;
    const viewer = viewerOf(res);
    const before = await getPreferences(db, viewer);
    const saved = await savePreferences(db, viewer, input, clock.now());
    sendProfile(res, saved);
    if (saved.ok && before && letsMoreThrough(before, saved.profile.preferences)) scoreRightAway(viewer);
  });

  api.post("/profile/:kind", requireViewer, async (req, res) => {
    const kind = factKindOf(String(req.params.kind), res);
    if (!kind) return;
    const entry = parse(factInputs[kind] as z.ZodType<ParsedFact<FactKind>>, req.body, res);
    if (!entry) return;
    sendProfile(res, await addFact(db, viewerOf(res), kind, entry, clock.now()), 201);
  });

  api.put("/profile/:kind/:id", requireViewer, async (req, res) => {
    const kind = factKindOf(String(req.params.kind), res);
    if (!kind) return;
    const entry = parse(factInputs[kind] as z.ZodType<ParsedFact<FactKind>>, req.body, res);
    if (!entry) return;
    sendProfile(res, await editFact(db, viewerOf(res), kind, String(req.params.id), entry, clock.now()));
  });

  api.delete("/profile/:kind/:id", requireViewer, async (req, res) => {
    const kind = factKindOf(String(req.params.kind), res);
    if (!kind) return;
    sendProfile(res, await deleteFact(db, viewerOf(res), kind, String(req.params.id), clock.now()));
  });

  api.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Logs only the method, path (no query string) and a scrubbed error summary.
  const handleError: ErrorRequestHandler = (err, req, res, _next) => {
    // Body parser errors: the client's fault, so no log.
    const bodyError = (err as { type?: string }).type;
    if (bodyError === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid request" });
      return;
    }
    if (bodyError === "entity.too.large") {
      res.status(413).json({ error: "Request too large" });
      return;
    }
    // Not a failure: the search was given up on before it kept the database busy for everyone.
    if (err instanceof SearchTooBroadError) {
      res.status(422).json(SEARCH_TOO_BROAD);
      return;
    }
    logger.error("request_failed", err, { method: req.method, path: req.originalUrl.split("?")[0] });
    res.status(500).json({ error: "Something went wrong" });
  };
  api.use(handleError);

  app.use("/api", api);
  return app;
}
