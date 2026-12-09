import {
  applicationDetails,
  applicationsResponse,
  deleteApplicationResponse,
  demoStatusResponse,
  signOutResponse,
  jobDetails,
  jobListingsResponse,
  startDemoResponse,
  viewerResponse,
  type AddElsewhereRequest,
  type AddNoteRequest,
  type AddStageChangeRequest,
  type EditNoteRequest,
  type EditStageChangeRequest,
  type JobListingTab,
  type UpdateApplicationRequest,
} from "@ardua/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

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

export async function fetchJobListings(tab: JobListingTab) {
  return jobListingsResponse.parse(await request(`/api/job-listings?tab=${tab}`));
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
