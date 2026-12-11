import {
  aiUsageResponse,
  applicationDetails,
  applicationsResponse,
  deleteApplicationResponse,
  fetchStatusResponse,
  howItWorksResponse,
  demoStatusResponse,
  deleteAccountResponse,
  signOutResponse,
  jobDetails,
  hiddenCompany,
  hiddenResponse,
  hidingResponse,
  scoreResponse,
  jobListingsResponse,
  parseResumeResponse,
  profile,
  profileChangesResponse,
  profileResponse,
  resume,
  resumesResponse,
  savedSearch,
  scoringResponse,
  savedSearchesResponse,
  startDemoResponse,
  viewerResponse,
  watchedCompaniesResponse,
  findCompanyResponse,
  addCompanyResponse,
  type AddCompanyRequest,
  type AddElsewhereRequest,
  type AddNoteRequest,
  type AddStageChangeRequest,
  type EditNoteRequest,
  type EditStageChangeRequest,
  type FactKind,
  type JobDetails,
  type JobListingTab,
  type ParseRefusal,
  type ParseResumeResponse,
  type PreferencesInput,
  type Profile,
  type SavedSearchInput,
  type SearchCriteria,
  type SetupProfileRequest,
  type UpdateApplicationRequest,
} from "@ardua/shared";
import { useMutation, useQuery, useQueryClient, type QueryClient } from "@tanstack/react-query";

// A failed API request, with the server's message when it sent one.
export class ApiError extends Error {
  readonly status: number;
  readonly serverMessage: string | null;
  constructor(status: number, serverMessage: string | null) {
    super(serverMessage ?? `Request failed with ${status}`);
    this.status = status;
    this.serverMessage = serverMessage;
  }
}

async function request(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(path, { ...init, headers: { Accept: "application/json", ...init?.headers } });
  if (!res.ok) {
    const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
    throw new ApiError(res.status, typeof body?.error === "string" ? body.error : null);
  }
  return res.json();
}

export async function fetchSession() {
  return viewerResponse.parse(await request("/api/session"));
}

// What narrows the Jobs feed: one of the viewer's Saved Searches, or criteria from the search bar.
export type FeedSearch = { savedSearchId: string } | { criteria: SearchCriteria };

export async function fetchJobListings(tab: JobListingTab, search: FeedSearch | null = null) {
  const params = new URLSearchParams({ tab });
  if (search && "savedSearchId" in search) params.set("savedSearch", search.savedSearchId);
  if (search && "criteria" in search) {
    const { keywords, places, workModes, postedWithinDays } = search.criteria;
    if (keywords) params.set("keywords", keywords);
    for (const place of places) params.append("place", place);
    for (const mode of workModes) params.append("workMode", mode);
    if (postedWithinDays !== null) params.set("postedWithin", String(postedWithinDays));
  }
  return jobListingsResponse.parse(await request(`/api/job-listings?${params.toString()}`));
}

// Job Listings waiting to be scored. Out of date whenever the feed is.
export function useScoring() {
  return useQuery({
    queryKey: ["job-listings", "feed", "scoring"],
    queryFn: async () => scoringResponse.parse(await request("/api/scoring")),
  });
}

export async function fetchJobDetails(id: string) {
  return jobDetails.parse(await request(`/api/job-listings/${encodeURIComponent(id)}`));
}

export async function startDemo() {
  return startDemoResponse.parse(await request("/api/demo", { method: "POST" }));
}

export async function fetchDemoStatus() {
  return demoStatusResponse.parse(await request("/api/demo"));
}

export async function resetDemo() {
  return demoStatusResponse.parse(await request("/api/demo/reset", { method: "POST" }));
}

const sessionQuery = { queryKey: ["viewer"], queryFn: fetchSession };

// The signed-in account, or null. Shared by the shell and every page.
export function useViewer() {
  return useQuery({ ...sessionQuery, select: (s) => s.viewer });
}

// Whether to offer Sign in with Google (off on pull-request previews).
export function useGoogleSignInOffered(): boolean {
  return useQuery({ ...sessionQuery, select: (s) => s.signInWithGoogle }).data ?? false;
}

// Sign out: ends the session, then everything is refetched as a signed-out visitor.
export function useSignOut() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => signOutResponse.parse(await request("/api/sign-out", { method: "POST" })),
    onSuccess: () => queryClient.resetQueries(),
  });
}

// Delete account: then everything is refetched as a signed-out visitor.
export function useDeleteAccount() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async () => deleteAccountResponse.parse(await request("/api/account", { method: "DELETE" })),
    onSuccess: () => queryClient.resetQueries(),
  });
}

// Try the demo: creates (or resumes) a Demo Account, then refetches everything as it.
export function useStartDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: startDemo,
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

// One Job Listing and the viewer's Match, for the job details panel.
export function useJobDetails(id: string) {
  return useQuery({ queryKey: ["job-listings", "details", id], queryFn: () => fetchJobDetails(id) });
}

const SCORING_POLL_MS = 1000;

// Scores an unscored Job Listing: on its own once `auto` is true, or when `refetch` is called. A
// query, so leaving and coming back while it runs doesn't ask (and pay) twice; its answer, such as
// "Not scored yet", is kept a few minutes rather than asked for again. While another request (a second
// tab, or one from before a reload) is scoring it, this one keeps asking until there's an answer.
export function useScoreJobListing(id: string, auto: boolean) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["match-score", id],
    queryFn: async () => {
      const path = `/api/job-listings/${encodeURIComponent(id)}/score`;
      const ask = async () => {
        const { jobListing, refusal } = scoreResponse.parse(await request(path, { method: "POST" }));
        return refusal === "in_progress" ? null : { jobListing, refusal };
      };
      let scored = await ask();
      while (!scored) {
        await new Promise((resolve) => setTimeout(resolve, SCORING_POLL_MS));
        scored = await ask();
      }
      void queryClient.invalidateQueries({ queryKey: ["demo-status"] });
      void queryClient.invalidateQueries({ queryKey: ["ai-usage"] });
      if (!scored.refusal) {
        // Unless its description was replaced meanwhile, which made this Match out of date.
        const key = ["job-listings", "details", id];
        const shown = queryClient.getQueryData<JobDetails>(key);
        if (!shown || shown.description === scored.jobListing.description) {
          queryClient.setQueryData(key, scored.jobListing);
        }
        void queryClient.invalidateQueries({ queryKey: ["job-listings"] });
        void queryClient.invalidateQueries({ queryKey: ["applications"] });
      }
      return scored;
    },
    enabled: auto,
    retry: false,
    staleTime: Infinity,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

// "Paste full description", for a Job Listing that came without one, or to replace one pasted before.
export function usePasteDescription(id: string) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (description: string) =>
      jobDetails.parse(
        await request(
          `/api/job-listings/${encodeURIComponent(id)}/description`,
          sendJson("PUT", { description }),
        ),
      ),
    onSuccess: (saved) => {
      queryClient.setQueryData(["job-listings", "details", id], saved);
      // Any Match of the earlier text is gone, so forget its answer and score the new text.
      void queryClient.resetQueries({ queryKey: ["match-score", id] });
      void queryClient.invalidateQueries({ queryKey: ["job-listings"] });
      void queryClient.invalidateQueries({ queryKey: ["applications"] });
    },
  });
}

// This month's AI usage against the User's limit.
export function useAiUsage() {
  return useQuery({
    queryKey: ["ai-usage"],
    queryFn: async () => aiUsageResponse.parse(await request("/api/ai-usage")),
  });
}

// The public numbers on How it works.
export function useHowItWorks() {
  return useQuery({
    queryKey: ["how-it-works"],
    queryFn: async () => howItWorksResponse.parse(await request("/api/how-it-works")),
  });
}

// When Job Listings were last fetched, and whether that's too long ago.
export function useFetchStatus() {
  return useQuery({
    queryKey: ["fetch-status"],
    queryFn: async () => fetchStatusResponse.parse(await request("/api/fetch-status")),
  });
}

// When the Demo Account ends and how many live Matches it has left.
export function useDemoStatus(enabled: boolean) {
  return useQuery({ queryKey: ["demo-status"], queryFn: fetchDemoStatus, enabled });
}

// Reset demo: fresh sample data, then refetches everything.
export function useResetDemo() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: resetDemo,
    onSuccess: () => queryClient.invalidateQueries(),
  });
}

// Applications ---------------------------------------------------------------

const sendJson = (method: string, body?: unknown): RequestInit => ({
  method,
  headers: { "Content-Type": "application/json" },
  body: body === undefined ? undefined : JSON.stringify(body),
});

const applicationUrl = (id: string) => `/api/applications/${encodeURIComponent(id)}`;

export async function fetchApplications() {
  return applicationsResponse.parse(await request("/api/applications")).applications;
}

export async function fetchApplication(id: string) {
  return applicationDetails.parse(await request(applicationUrl(id)));
}

// Every change to an Application can move a card's Stage, a row on the Applications page,
// or the panel, so each one refetches all three.
function useApplicationMutation<T>(mutationFn: (input: T) => Promise<unknown>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["job-listings"] }),
        queryClient.invalidateQueries({ queryKey: ["applications"] }),
      ]);
    },
  });
}

export function useApplications(enabled = true) {
  return useQuery({ queryKey: ["applications", "list"], queryFn: fetchApplications, enabled });
}

export function useApplication(id: string) {
  return useQuery({ queryKey: ["applications", "details", id], queryFn: () => fetchApplication(id) });
}

// Saves a Job Listing as an Application at Stage Saved.
export function useSaveApplication() {
  return useApplicationMutation(async (jobListingId: string) =>
    applicationDetails.parse(await request("/api/applications", sendJson("POST", { jobListingId }))),
  );
}

export function useAddFoundElsewhere() {
  return useApplicationMutation(async (job: AddElsewhereRequest) =>
    applicationDetails.parse(await request("/api/applications/elsewhere", sendJson("POST", job))),
  );
}

export function useDeleteApplication() {
  return useApplicationMutation(async (id: string) =>
    deleteApplicationResponse.parse(await request(applicationUrl(id), sendJson("DELETE"))),
  );
}

// Every edit to one Application, each answered with the Application as it now stands.
export function useApplicationEdits(id: string) {
  const url = applicationUrl(id);
  const edit = (path: string, method: string, body?: unknown) =>
    request(`${url}${path}`, sendJson(method, body)).then((b) => applicationDetails.parse(b));
  return {
    setResumeSent: useApplicationMutation((body: UpdateApplicationRequest) => edit("", "PATCH", body)),
    moveStage: useApplicationMutation((body: AddStageChangeRequest) => edit("/stage-changes", "POST", body)),
    editStageChange: useApplicationMutation(
      ({ changeId, ...body }: EditStageChangeRequest & { changeId: string }) =>
        edit(`/stage-changes/${changeId}`, "PATCH", body),
    ),
    addNote: useApplicationMutation((body: AddNoteRequest) => edit("/notes", "POST", body)),
    editNote: useApplicationMutation(({ noteId, ...body }: EditNoteRequest & { noteId: string }) =>
      edit(`/notes/${noteId}`, "PATCH", body),
    ),
    deleteNote: useApplicationMutation((noteId: string) => edit(`/notes/${noteId}`, "DELETE")),
  };
}

// Resumes ---------------------------------------------------------------------

// The viewer's Resumes, newest first.
export function useResumes() {
  return useQuery({
    queryKey: ["resumes"],
    queryFn: async () => resumesResponse.parse(await request("/api/resumes")).resumes,
  });
}

const resumeUrl = (id: string) => `/api/resumes/${encodeURIComponent(id)}`;

// What Matches are judged from has changed (a Resume, or the Profile), which can change every one. So
// answers from scoring are forgotten too.
function refetchMatches(queryClient: QueryClient) {
  void queryClient.resetQueries({ queryKey: ["match-score"] });
  void queryClient.invalidateQueries({ queryKey: ["job-listings"] });
  void queryClient.invalidateQueries({ queryKey: ["applications"] });
}

export function useResumeActions() {
  const queryClient = useQueryClient();
  const useAction = <T>(path: (input: T) => string, method: string) =>
    useMutation({
      mutationFn: async (input: T) =>
        resumesResponse.parse(await request(path(input), sendJson(method))).resumes,
      onSuccess: (resumes) => {
        queryClient.setQueryData(["resumes"], resumes);
        refetchMatches(queryClient);
      },
    });
  return {
    makePrimary: useAction((id: string) => `${resumeUrl(id)}/primary`, "PUT"),
    remove: useAction(
      ({ id, newPrimary }: { id: string; newPrimary?: string }) =>
        resumeUrl(id) + (newPrimary ? `?newPrimary=${encodeURIComponent(newPrimary)}` : ""),
      "DELETE",
    ),
  };
}

// Adds a Resume from a file or from pasted text.
export function useAddResume() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (from: File | string) =>
      resume.parse(
        typeof from === "string"
          ? await request("/api/resumes/text", sendJson("POST", { text: from }))
          : await request("/api/resumes/file", {
              method: "POST",
              headers: {
                "Content-Type": "application/octet-stream",
                "X-File-Name": encodeURIComponent(from.name.replace(/\p{Cs}/gu, "")),
              },
              body: from,
            }),
      ),
    onSuccess: async () => {
      refetchMatches(queryClient);
      await queryClient.invalidateQueries({ queryKey: ["resumes"] });
    },
  });
}

const PARSE_POLL_MS = 1000;

export type ResumeReading = { parse: ParseResumeResponse["parse"]; refusal: FinalRefusal | null };
export type FinalRefusal = Exclude<ParseRefusal, "in_progress">;

// Has the AI read a Resume. While another request (a second tab, or one from before a reload) is
// reading it, this one keeps asking. Being unable to is an answer, never an error.
async function readResume(id: string): Promise<ResumeReading> {
  try {
    for (;;) {
      const { parse, refusal } = parseResumeResponse.parse(
        await request(`${resumeUrl(id)}/parse`, { method: "POST" }),
      );
      if (refusal !== "in_progress") return { parse, refusal };
      await new Promise((resolve) => setTimeout(resolve, PARSE_POLL_MS));
    }
  } catch {
    return { parse: null, refusal: "failed" };
  }
}

export function useReadResume() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: readResume,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["ai-usage"] }),
  });
}

// What a Resume would add to the Profile or change in it, once the AI has read it. A query, so the
// double mount in development asks once.
export function useProfileChanges(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["profile-changes", id],
    queryFn: async () => {
      const { refusal } = await readResume(id);
      void queryClient.invalidateQueries({ queryKey: ["ai-usage"] });
      if (refusal) return { refusal, changes: null };
      const { changes } = profileChangesResponse.parse(await request(`${resumeUrl(id)}/profile-changes`));
      return { refusal: null, changes };
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

// Makes the changes the User ticked.
export function useUpdateProfileFromResume() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, accept }: { id: string; accept: string[] }) =>
      profile.parse(await request(`${resumeUrl(id)}/profile-changes`, sendJson("POST", { accept }))),
    onSuccess: (saved) => {
      queryClient.setQueryData(["profile"], saved);
      refetchMatches(queryClient);
      return queryClient.invalidateQueries({ queryKey: ["resumes"] });
    },
  });
}

// Saved Searches -------------------------------------------------------------

const savedSearchUrl = (id: string) => `/api/saved-searches/${encodeURIComponent(id)}`;

export function useSavedSearches() {
  return useQuery({
    queryKey: ["saved-searches"],
    queryFn: async () => savedSearchesResponse.parse(await request("/api/saved-searches")),
  });
}

// Opens a Saved Search, which marks it seen: how many Job Listings were new since the last visit.
// A query, so the double mount in development opens it once; nothing but opening it again refetches.
export function useOpenSavedSearch(id: string) {
  const queryClient = useQueryClient();
  return useQuery({
    queryKey: ["saved-search-opened", id],
    queryFn: async () => {
      const opened = savedSearch.parse(await request(`${savedSearchUrl(id)}/view`, sendJson("POST")));
      void queryClient.invalidateQueries({ queryKey: ["saved-searches"] });
      return opened;
    },
    retry: false,
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  });
}

function useSavedSearchMutation<T, R>(mutationFn: (input: T) => Promise<R>) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn,
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["saved-searches"] }),
        queryClient.invalidateQueries({ queryKey: ["job-listings", "feed"] }),
      ]);
    },
  });
}

// Creates a Saved Search, or edits the one with this id.
export function useSaveSavedSearch() {
  return useSavedSearchMutation(async ({ id, ...input }: SavedSearchInput & { id?: string }) =>
    savedSearch.parse(
      id
        ? await request(savedSearchUrl(id), sendJson("PUT", input))
        : await request("/api/saved-searches", sendJson("POST", input)),
    ),
  );
}

export function useDeleteSavedSearch() {
  return useSavedSearchMutation((id: string) => request(savedSearchUrl(id), sendJson("DELETE")));
}

// Watched Companies -------------------------------------------------------------

export function useWatchedCompanies() {
  return useQuery({
    queryKey: ["watched-companies"],
    queryFn: async () => watchedCompaniesResponse.parse(await request("/api/watched-companies")),
  });
}

export function useFindCompany() {
  return useMutation({
    mutationFn: async (query: string) =>
      findCompanyResponse.parse(await request("/api/watched-companies/find", sendJson("POST", { query }))),
  });
}

// Its Job Listings are in the Jobs feed at once.
export function useAddCompany() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (company: AddCompanyRequest) =>
      addCompanyResponse.parse(await request("/api/watched-companies", sendJson("POST", company))),
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["watched-companies"] }),
        queryClient.invalidateQueries({ queryKey: ["job-listings", "feed"] }),
      ]);
    },
  });
}

// Hiding ----------------------------------------------------------------------

export function useHidden() {
  return useQuery({
    queryKey: ["hidden"],
    queryFn: async () => hiddenResponse.parse(await request("/api/hidden")),
  });
}

// Hiding or undoing it changes the lists of Job Listings, the open one, and Settings.
export function useHidingActions() {
  const queryClient = useQueryClient();
  const useAction = <T>(mutationFn: (id: string) => Promise<T>) =>
    useMutation({
      mutationFn,
      // Not waited for, so the notice with Undo shows at once.
      onSuccess: () => {
        void queryClient.invalidateQueries({ queryKey: ["job-listings"] });
        void queryClient.invalidateQueries({ queryKey: ["hidden"] });
      },
    });
  const hidden = (path: string, method: string) =>
    request(path, sendJson(method)).then((b) => hidingResponse.parse(b));
  const jobListing = (id: string) => `/api/job-listings/${encodeURIComponent(id)}/hidden`;
  return {
    hideJobListing: useAction((id) => hidden(jobListing(id), "PUT")),
    unhideJobListing: useAction((id) => hidden(jobListing(id), "DELETE")),
    // Given one of the company's Job Listings.
    hideCompany: useAction(async (jobListingId) =>
      hiddenCompany.parse(await request("/api/hidden-companies", sendJson("POST", { jobListingId }))),
    ),
    unhideCompany: useAction((id) => hidden(`/api/hidden-companies/${encodeURIComponent(id)}`, "DELETE")),
  };
}

// Profile ---------------------------------------------------------------------

export async function fetchProfile() {
  return profileResponse.parse(await request("/api/profile")).profile;
}

export function useProfile() {
  return useQuery({ queryKey: ["profile"], queryFn: fetchProfile });
}

// Setup's Save Profile. The viewer isn't refetched here: setup stays open to show its last
// step (the Shell keeps it up even if the session is refetched), and finishSetup moves on.
export function useSetUpProfile() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (body: SetupProfileRequest) =>
      profile.parse(await request("/api/profile", sendJson("POST", body))),
    onSuccess: (saved) => queryClient.setQueryData(["profile"], saved),
  });
}

// Leaves setup: the viewer now has a Profile, so the app opens.
export function useFinishSetup() {
  const queryClient = useQueryClient();
  return () => queryClient.invalidateQueries({ queryKey: ["viewer"] });
}

// Every edit on the Profile page, each answered with the Profile as it now stands.
export function useProfileEdits() {
  const queryClient = useQueryClient();
  const edit = (path: string, method: string, body?: unknown) =>
    request(`/api/profile${path}`, sendJson(method, body)).then((b) => profile.parse(b));
  const useEdit = <T>(fn: (input: T) => Promise<Profile>) =>
    useMutation({
      mutationFn: fn,
      onSuccess: (saved) => {
        queryClient.setQueryData(["profile"], saved);
        refetchMatches(queryClient);
      },
    });
  return {
    savePreferences: useEdit((body: PreferencesInput) => edit("/preferences", "PUT", body)),
    addFact: useEdit(({ kind, entry }: { kind: FactKind; entry: unknown }) =>
      edit(`/${kind}`, "POST", entry),
    ),
    editFact: useEdit(({ kind, id, entry }: { kind: FactKind; id: string; entry: unknown }) =>
      edit(`/${kind}/${encodeURIComponent(id)}`, "PUT", entry),
    ),
    deleteFact: useEdit(({ kind, id }: { kind: FactKind; id: string }) =>
      edit(`/${kind}/${encodeURIComponent(id)}`, "DELETE"),
    ),
  };
}
