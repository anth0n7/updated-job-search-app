// Test-only: our own API, faked at fetch for component tests. It keeps a little state, so
// a save or a Stage change shows up in the next read, and records every write.
import type {
  AccountKind,
  AiUsageResponse,
  ApplicationDetails,
  ApplicationRow,
  ApplicationsResponse,
  DemoStatusResponse,
  FetchStatusResponse,
  HiddenCompany,
  HiddenResponse,
  HowItWorksResponse,
  JobCard,
  JobDetails,
  JobListingsResponse,
  ParseResumeResponse,
  Profile,
  ProfileChange,
  Resume,
  SavedSearch,
  SavedSearchesResponse,
  ScoreRefusal,
  ScoreResponse,
  ScoringResponse,
  Stage,
  JobListingTab,
  ViewerResponse,
  AddCompanyRequest,
  FindCompanyResponse,
  WatchedCompaniesResponse,
} from "@ardua/shared";
import { factKinds } from "@ardua/shared";
import { vi } from "vitest";

export interface FakeJob {
  card: JobCard;
  handAdded?: boolean;
  sources?: JobDetails["sources"];
  // Why it has no Match. Given, it starts unscored; scoring or pasting a description clears it.
  unscored?: JobDetails["unscored"];
  // What hides it.
  hiddenBy?: JobDetails["hiddenBy"];
  // Its Match is out of date until it's scored.
  outOfDate?: boolean;
  // The description the viewer pasted.
  pasted?: string;
  originalUrl?: string;
  // When it closed, and when its wording changed after an Application froze it.
  closedAt?: string;
  listingChangedAt?: string;
  // It reached the feed since the viewer's last visit, so it's under New.
  isNew?: boolean;
}

export interface FakeApplication {
  id: string;
  jobListingId: string;
  stage: Stage;
  resumeSentId: string | null;
  timeline: ApplicationDetails["timeline"];
}

export interface Write {
  method: string;
  path: string;
  body: unknown;
}

export const RESUMES = [{ id: "r1", fileName: "Sam_Rivera_Resume.pdf" }];
const NOW = "2026-12-01T12:00:00.000Z";

export function jobCard(id: string, title: string, overrides: Partial<JobCard> = {}): JobCard {
  return {
    id,
    title,
    companyName: `${title} Co`,
    companyDomain: null,
    locationText: "United States",
    workMode: "remote",
    salaryText: null,
    checkLocation: false,
    postedAt: "2026-12-01T00:00:00.000Z",
    source: null,
    credits: [],
    match: { label: "good", warnings: [], conflictQuote: null },
    applicationStage: null,
    ...overrides,
  };
}

// The sample Profile, trimmed: what a Demo Account starts with.
export function sampleProfile(): Profile {
  return {
    preferences: {
      homeCity: "Columbus",
      homeState: "OH",
      targetTitles: ["Junior Software Engineer", "Frontend Developer"],
      level: "entry",
      workModes: ["remote", "hybrid"],
      acceptablePlaces: ["Remote (US)", "Columbus, OH"],
      relatedRolesAllowed: true,
      employmentTypes: ["full_time"],
    },
    experience: [
      {
        id: "exp1",
        quote: "Software Developer Intern, Buckeye Logistics",
        title: "Software Developer Intern",
        organization: "Buckeye Logistics",
        field: "Software development",
        kind: "internship",
        startDate: "2025-06",
        endDate: "2025-12",
        partTime: false,
      },
      {
        id: "exp2",
        quote: "IT Help Desk Assistant (part-time)",
        title: "IT Help Desk Assistant",
        organization: "The Ohio State University",
        field: "IT support",
        kind: "professional",
        startDate: "2022",
        endDate: "2024-05",
        partTime: true,
      },
    ],
    education: [
      {
        id: "edu1",
        quote: "B.S. Computer Science",
        school: "The Ohio State University",
        credential: "B.S.",
        field: "Computer Science",
        endDate: "2025-05",
      },
    ],
    certifications: [],
    skills: [
      { id: "sk1", quote: "TypeScript", name: "TypeScript" },
      { id: "sk2", quote: null, name: "Docker" },
    ],
    projects: [
      { id: "pr1", quote: "a budgeting app", name: "Budget Buddy", description: "A budgeting app." },
    ],
    years: {
      professional: [{ field: "IT support", months: 18, approximate: true }],
      internships: [{ field: "Software development", months: 7, approximate: false }],
    },
  };
}

export function fakeResume(overrides: Partial<Resume> = {}): Resume {
  return {
    id: "resume1",
    fileName: "nurse.pdf",
    isPrimary: true,
    createdAt: NOW,
    profileUpdatedAt: null,
    redactedText: "[NAME]\nRegistered Nurse, Dayton General Hospital",
    ...overrides,
  };
}

export function createFakeApi({
  jobs,
  applications = [],
  viewerKind = "demo",
  signInWithGoogle = true,
  profile = viewerKind === "demo" ? sampleProfile() : null,
  // Answers every Profile edit with this status and message instead (a refusal).
  refuseProfileEdits,
  scoring = [],
  refusePaste,
  refuseHiding = false,
  liveMatchesLeft = 5,
  resumes = [],
  parses = [],
  profileChanges = [],
  refuseResume,
  savedSearches = [],
  refuseSearch,
  waitingToBeScored = { waiting: 0, standing: "ok" },
  watchedCompanies = { companies: [], additionsLeft: 10 },
  foundBoards = { boards: [], problem: "not_found" },
  aiUsage = { usedMicroUsd: 0, limitMicroUsd: 1_000_000, resetsAt: "2027-01-01T00:00:00.000Z" },
  fetchStatus = { lastFetchedAt: null, overdue: false },
  howItWorks = {
    lastFetch: null,
    overdue: false,
    activeJobListings: 0,
    newToday: 0,
    matchesThisMonth: 0,
    sources: [],
    cutOffCompanies: [],
  },
}: {
  jobs: FakeJob[];
  applications?: FakeApplication[];
  // Who is signed in; null for a signed-out visitor. Sign out makes it null.
  viewerKind?: AccountKind | null;
  signInWithGoogle?: boolean;
  // The viewer's Profile; null before setup. Edits change it.
  profile?: Profile | null;
  refuseProfileEdits?: { status: number; error: string };
  // What each request to score does, in order: a refusal, a server error, or (by default) a Match.
  scoring?: (ScoreRefusal | "error" | "match")[];
  refusePaste?: { status: number; error: string };
  // Hiding or unhiding a Job Listing fails.
  refuseHiding?: boolean;
  liveMatchesLeft?: number;
  // The viewer's Resumes, newest first.
  resumes?: Resume[];
  // What each request to read a Resume answers, in order. With none left it's a server error.
  parses?: ParseResumeResponse[];
  // What any Resume would change in the Profile. Accepting only marks the Resume as used.
  profileChanges?: ProfileChange[];
  refuseResume?: { status: number; error: string };
  savedSearches?: SavedSearch[];
  // Answers every search (one with keywords or a Saved Search) with this status and message instead,
  // and an edited Saved Search says it's too broad.
  refuseSearch?: { status: number; error: string };
  waitingToBeScored?: ScoringResponse;
  watchedCompanies?: WatchedCompaniesResponse;
  // What looking for any company's board finds.
  foundBoards?: FindCompanyResponse;
  aiUsage?: AiUsageResponse;
  fetchStatus?: FetchStatusResponse;
  howItWorks?: HowItWorksResponse;
}) {
  const state = {
    jobs: [...jobs],
    applications: [...applications],
    viewerKind,
    profile,
    savedSearches: [...savedSearches],
  };
  const writes: Write[] = [];
  let nextId = 1;
  const newId = (prefix: string) => `${prefix}${nextId++}`;

  const appFor = (jobId: string) => state.applications.find((a) => a.jobListingId === jobId);
  const job = (id: string) => state.jobs.find((j) => j.card.id === id);

  const details = (a: FakeApplication): ApplicationDetails => ({
    id: a.id,
    jobListingId: a.jobListingId,
    stage: a.stage,
    resumeSentId: a.resumeSentId,
    resumes: RESUMES,
    handAdded: !!job(a.jobListingId)?.handAdded,
    timeline: [...a.timeline].sort((x, y) => x.at.localeCompare(y.at)),
  });

  // As the server does: the latest dated Stage change; among changes dated the same moment, the one
  // recorded last (details sorts stably, and the timeline is kept in the order recorded).
  const syncStage = (a: FakeApplication) => {
    const stages = details(a).timeline.filter((e) => e.kind === "stage");
    a.stage = stages.at(-1)!.stage;
  };
  // As the server refuses: a Stage change dated after now would stay current whatever came next.
  const isFuture = (at: string | undefined) => at !== undefined && new Date(at).getTime() > Date.now();
  const FUTURE_DATE = { error: "A Stage change can't be dated in the future" };

  const card = (j: FakeJob): JobCard => ({ ...j.card, applicationStage: appFor(j.card.id)?.stage ?? null });

  const jobDetails = (j: FakeJob): JobDetails => {
    const { match, ...rest } = card(j);
    const unscored =
      j.unscored !== undefined
        ? j.unscored
        : j.handAdded
          ? { reason: "not_in_demo" as const, detail: null }
          : null;
    return {
      ...rest,
      description: j.pasted ?? `About the ${j.card.title} role.`,
      hiddenBy: hiddenBy(j),
      descriptionPasted: j.pasted !== undefined,
      handAdded: !!j.handAdded,
      sources: j.sources ?? [],
      originalUrl: j.originalUrl ?? j.sources?.[0]?.url ?? null,
      closedAt: j.closedAt ?? null,
      listingChangedAt: j.listingChangedAt ?? null,
      applicationId: appFor(j.card.id)?.id ?? null,
      unscored,
      match: unscored
        ? null
        : {
            ...match!,
            isLoose: false,
            outOfDate: !!j.outOfDate,
            summary: `Why ${j.card.title} is ${match!.label}.`,
            locationQuote: "Remote (US)",
            counts: { met: 0, partial: 0, notMet: 0, unknown: 0 },
            requirements: [],
          },
    };
  };

  const companies: HiddenCompany[] = [];
  const hiddenBy = (j: FakeJob): JobDetails["hiddenBy"] =>
    j.hiddenBy ?? (companies.some((c) => c.companyName === j.card.companyName) ? "company" : null);

  const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
  const notFound = () => json({ error: "Not found" }, 404);

  async function handle(method: string, path: string, body: unknown): Promise<Response> {
    if (path === "/api/session") {
      const res: ViewerResponse = {
        viewer: state.viewerKind
          ? { name: "Sam Rivera", kind: state.viewerKind, expiresAt: null, hasProfile: !!state.profile }
          : null,
        signInWithGoogle,
      };
      return json(res);
    }
    if (path === "/api/sign-out" && method === "POST") {
      state.viewerKind = null;
      return json({ signedOut: true });
    }
    if (path === "/api/account" && method === "DELETE") {
      state.viewerKind = null;
      return json({ deleted: true });
    }
    if (path === "/api/demo" && method === "GET") {
      const res: DemoStatusResponse = {
        expiresAt: "2026-12-02T12:00:00.000Z",
        liveMatchesLeft,
        liveMatchesPerDemo: 5,
      };
      return json(res);
    }
    if (path.startsWith("/api/profile")) return handleProfile(method, path, body);
    if (path.startsWith("/api/job-listings?")) {
      const params = new URLSearchParams(path.split("?")[1]);
      const savedId = params.get("savedSearch");
      const saved = state.savedSearches.find((s) => s.id === savedId);
      if (savedId && !saved) return notFound();
      if (refuseSearch && (saved || params.has("keywords"))) {
        return json({ error: refuseSearch.error }, refuseSearch.status);
      }
      // A search finds titles that contain its keywords; its other criteria are ignored here.
      const keywords = (saved?.keywords ?? params.get("keywords") ?? "").toLowerCase();
      const found = state.jobs.filter(
        (j) => !j.handAdded && !hiddenBy(j) && j.card.title.toLowerCase().includes(keywords),
      );
      // As the server sorts them into tabs: a conflict is Probably not for you, and New holds what
      // reached the feed since the last visit.
      const conflict = (j: FakeJob) => (j.card.match?.conflictQuote ?? null) !== null;
      const inTab: Record<JobListingTab, (j: FakeJob) => boolean> = {
        "for-you": (j) => !conflict(j),
        new: (j) => !conflict(j) && !!j.isNew,
        "not-for-you": conflict,
      };
      const tab = (params.get("tab") ?? "for-you") as JobListingTab;
      const res: JobListingsResponse = {
        jobListings: found.filter(inTab[tab]).map(card),
        counts: {
          "for-you": found.filter(inTab["for-you"]).length,
          new: found.filter(inTab.new).length,
          "not-for-you": found.filter(inTab["not-for-you"]).length,
        },
      };
      return json(res);
    }
    if (path === "/api/fetch-status") return json(fetchStatus);
    if (path === "/api/how-it-works") return json(howItWorks);
    if (path.startsWith("/api/saved-searches")) return handleSavedSearches(method, path, body);
    if (path === "/api/watched-companies" && method === "GET") return json(watchedCompanies);
    if (path === "/api/watched-companies/find") return json(foundBoards);
    if (path === "/api/watched-companies") {
      const { companyName, provider } = body as AddCompanyRequest;
      const { companies, additionsLeft } = watchedCompanies;
      watchedCompanies = {
        companies: [...companies, { id: newId("company"), companyName, provider }],
        additionsLeft: additionsLeft - 1,
      };
      return json({ companyName, jobListings: 12 }, 201);
    }
    if (path === "/api/scoring") return json(waitingToBeScored);
    if (path === "/api/ai-usage") return json(aiUsage);
    if (path === "/api/resumes") return json({ resumes });
    if (path === "/api/resumes/file" || path === "/api/resumes/text") {
      if (refuseResume) return json({ error: refuseResume.error }, refuseResume.status);
      resumes = [fakeResume({ id: newId("resume"), isPrimary: resumes.length === 0 }), ...resumes];
      return json(resumes[0], 201);
    }
    if (/^\/api\/resumes\/[^/]+\/parse$/.test(path)) {
      const reply = parses.shift();
      return reply ? json(reply) : json({ error: "Something went wrong" }, 500);
    }
    const resumeMatch = path.match(
      /^\/api\/resumes\/([^/?]+)(\/primary|\/profile-changes)?(?:\?newPrimary=(.+))?$/,
    );
    if (resumeMatch) {
      const [, id, part, newPrimary] = resumeMatch;
      if (part === "/profile-changes") {
        if (method === "GET") return json({ changes: profileChanges });
        resumes = resumes.map((r) => (r.id === id ? { ...r, profileUpdatedAt: NOW } : r));
        return json(state.profile);
      }
      const primary = part === "/primary" ? id : newPrimary;
      if (primary) resumes = resumes.map((r) => ({ ...r, isPrimary: r.id === primary }));
      if (method === "DELETE") resumes = resumes.filter((r) => r.id !== id);
      return json({ resumes });
    }
    if (path === "/api/hidden") {
      const res: HiddenResponse = {
        companies,
        jobListings: state.jobs
          .filter((j) => j.hiddenBy === "job_listing")
          .map(({ card: { id, title, companyName } }) => ({ id, title, companyName })),
      };
      return json(res);
    }
    const hideMatch = path.match(/^\/api\/job-listings\/([^/]+)\/hidden$/);
    if (hideMatch) {
      if (refuseHiding) return json({ error: "Something went wrong" }, 500);
      job(hideMatch[1]!)!.hiddenBy = method === "PUT" ? "job_listing" : null;
      return json({ hidden: method === "PUT" });
    }
    if (path === "/api/hidden-companies") {
      const { companyName } = job((body as { jobListingId: string }).jobListingId)!.card;
      const company = { id: newId("company"), companyName };
      companies.push(company);
      return json(company, 201);
    }
    const companyMatch = path.match(/^\/api\/hidden-companies\/([^/]+)$/);
    if (companyMatch) {
      const index = companies.findIndex((c) => c.id === companyMatch[1]);
      companies.splice(index, 1);
      return json({ hidden: false });
    }
    const scoreMatch = path.match(/^\/api\/job-listings\/([^/]+)\/score$/);
    if (scoreMatch) {
      const outcome = scoring.shift() ?? "match";
      if (outcome === "error") return json({ error: "Something went wrong" }, 500);
      const j = job(scoreMatch[1]!)!;
      if (outcome === "match") {
        j.unscored = null;
        j.outOfDate = false;
        if (state.viewerKind === "demo") liveMatchesLeft--;
      }
      const res: ScoreResponse = { jobListing: jobDetails(j), refusal: outcome === "match" ? null : outcome };
      return json(res);
    }
    const pasteMatch = path.match(/^\/api\/job-listings\/([^/]+)\/description$/);
    if (pasteMatch) {
      if (refusePaste) return json({ error: refusePaste.error }, refusePaste.status);
      const j = job(pasteMatch[1]!)!;
      j.unscored = { reason: "ready", detail: null };
      j.pasted = (body as { description: string }).description;
      return json(jobDetails(j));
    }
    const jobMatch = path.match(/^\/api\/job-listings\/([^/]+)$/);
    if (jobMatch) {
      const j = job(jobMatch[1]!);
      if (!j) return notFound();
      return json(jobDetails(j));
    }
    if (path === "/api/applications" && method === "GET") {
      const rows: ApplicationRow[] = state.applications.map((a) => {
        const j = job(a.jobListingId)!;
        const notes = details(a).timeline.filter((e) => e.kind === "note");
        return {
          id: a.id,
          stage: a.stage,
          updatedAt: NOW,
          jobListing: {
            id: j.card.id,
            title: j.card.title,
            companyName: j.card.companyName,
            companyDomain: null,
            locationText: j.card.locationText,
            handAdded: !!j.handAdded,
            closedAt: j.closedAt ?? null,
            listingChangedAt: j.listingChangedAt ?? null,
          },
          matchLabel: j.handAdded ? null : (j.card.match?.label ?? null),
          lastNote: notes.at(-1)?.body ?? null,
        };
      });
      const res: ApplicationsResponse = { applications: rows };
      return json(res);
    }
    if (path === "/api/applications" && method === "POST") {
      const { jobListingId } = body as { jobListingId: string };
      const a: FakeApplication = {
        id: newId("app"),
        jobListingId,
        stage: "saved",
        resumeSentId: null,
        timeline: [{ kind: "stage", id: newId("sc"), stage: "saved", at: NOW }],
      };
      state.applications.push(a);
      return json(details(a), 201);
    }
    if (path === "/api/applications/elsewhere" && method === "POST") {
      const input = body as { title: string; companyName: string };
      const id = newId("job");
      state.jobs.push({
        card: jobCard(id, input.title, { companyName: input.companyName }),
        handAdded: true,
      });
      return handle("POST", "/api/applications", { jobListingId: id });
    }

    const appMatch = path.match(/^\/api\/applications\/([^/]+)(\/(stage-changes|notes)(\/([^/]+))?)?$/);
    const a = appMatch && state.applications.find((x) => x.id === appMatch[1]);
    if (!appMatch || !a) return notFound();
    const [, , , part, , partId] = appMatch;
    const input = (body ?? {}) as Record<string, string>;
    if (!part) {
      if (method === "GET") return json(details(a));
      if (method === "PATCH") a.resumeSentId = input.resumeSentId ?? null;
      if (method === "DELETE") {
        state.applications = state.applications.filter((x) => x !== a);
        const handAdded = !!job(a.jobListingId)?.handAdded;
        if (handAdded) state.jobs = state.jobs.filter((j) => j.card.id !== a.jobListingId);
        return json({ deletedJobListing: handAdded });
      }
      return json(details(a));
    }
    if (part === "stage-changes" && method !== "DELETE" && isFuture(input.at)) return json(FUTURE_DATE, 400);
    if (method === "POST") {
      const at = input.at ?? NOW;
      a.timeline.push(
        part === "notes"
          ? { kind: "note", id: newId("n"), body: input.body!, at }
          : { kind: "stage", id: newId("sc"), stage: input.stage as Stage, at },
      );
      syncStage(a);
      return json(details(a), 201);
    }
    const entry = a.timeline.find((e) => e.id === partId);
    if (!entry) return notFound();
    // There's no deleting a Stage change, only a note.
    if (method === "DELETE" && part !== "notes") return notFound();
    if (method === "DELETE") a.timeline = a.timeline.filter((e) => e !== entry);
    if (method === "PATCH") Object.assign(entry, input);
    syncStage(a);
    return json(details(a));
  }

  function handleSavedSearches(method: string, path: string, body: unknown): Response {
    const [, id, view] = path.match(/^\/api\/saved-searches(?:\/([^/]+))?(\/view)?$/) ?? [];
    if (!id && method === "GET") {
      const res: SavedSearchesResponse = {
        savedSearches: state.savedSearches,
        lastCheckedAt: new Date(Date.now() - 2 * 60 * 60 * 1000).toISOString(),
      };
      return json(res);
    }
    const input = body as Omit<SavedSearch, "id" | "newCount" | "tooBroad" | "usaJobsNewestOnly">;
    if (!id) {
      const made: SavedSearch = {
        ...input,
        id: newId("search"),
        newCount: 0,
        tooBroad: false,
        usaJobsNewestOnly: false,
      };
      state.savedSearches.push(made);
      return json(made, 201);
    }
    const index = state.savedSearches.findIndex((s) => s.id === id);
    const current = state.savedSearches[index];
    if (!current) return notFound();
    if (view) {
      state.savedSearches[index] = { ...current, newCount: 0 };
      return json(current);
    }
    if (method === "DELETE") {
      state.savedSearches.splice(index, 1);
      return json({ deleted: true });
    }
    // The server counts an edited one again, so one too broad to search says so.
    const tooBroad = !!refuseSearch;
    state.savedSearches[index] = {
      ...current,
      ...input,
      tooBroad,
      newCount: tooBroad ? 0 : current.newCount,
    };
    return json(state.savedSearches[index]);
  }

  // The Profile, kept simply: entries are stored as sent, and the years are left as they were.
  function handleProfile(method: string, path: string, body: unknown): Response {
    if (method === "GET") return json({ profile: state.profile });
    if (refuseProfileEdits) return json({ error: refuseProfileEdits.error }, refuseProfileEdits.status);
    const input = (body ?? {}) as Record<string, unknown>;
    if (path === "/api/profile" && method === "POST") {
      if (state.profile)
        return json({ error: "Your Profile is already set up", code: "already_set_up" }, 409);
      const {
        experience = [],
        education = [],
        certifications = [],
        skills = [],
        projects = [],
        ...prefs
      } = input as Record<string, Record<string, unknown>[]>;
      const withIds = (list: Record<string, unknown>[]) =>
        list.map((e) => ({ id: newId("f"), quote: null, ...e })) as never;
      state.profile = {
        preferences: {
          relatedRolesAllowed: false,
          employmentTypes: ["full_time"],
          ...prefs,
        } as Profile["preferences"],
        experience: withIds(experience),
        education: withIds(education),
        certifications: withIds(certifications),
        skills: withIds(skills),
        projects: withIds(projects),
        years: { professional: [], internships: [] },
      };
      return json(state.profile, 201);
    }
    const p = state.profile;
    if (!p) return json({ error: "Finish setting up your Profile first" }, 409);
    if (path === "/api/profile/preferences" && method === "PUT") {
      p.preferences = input as Profile["preferences"];
      return json(p);
    }
    const m = path.match(/^\/api\/profile\/([^/]+)(\/([^/]+))?$/);
    const kind = factKinds.find((k) => k === m?.[1]);
    if (!m || !kind) return notFound();
    const list = p[kind] as { id: string; quote?: string | null }[];
    if (method === "POST") {
      list.push({ id: newId("f"), quote: null, ...input });
      return json(p, 201);
    }
    const index = list.findIndex((e) => e.id === m[3]);
    if (index < 0) return notFound();
    if (method === "PUT") list[index] = { ...list[index]!, ...input };
    if (method === "DELETE") list.splice(index, 1);
    return json(p);
  }

  vi.stubGlobal("fetch", async (input: RequestInfo | URL, init?: RequestInit) => {
    const path = String(input);
    const method = init?.method ?? "GET";
    const body = typeof init?.body === "string" ? (JSON.parse(init.body) as unknown) : undefined;
    if (method !== "GET") writes.push({ method, path, body });
    return handle(method, path, body);
  });

  return { state, writes };
}
