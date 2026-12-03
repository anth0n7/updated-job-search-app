import {
  demoStatusResponse,
  jobDetails,
  jobListingsResponse,
  startDemoResponse,
  viewerResponse,
  type JobListingTab,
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

export async function fetchViewer() {
  return viewerResponse.parse(await request("/api/session")).viewer;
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

// The signed-in account, or null. Shared by the shell and every page.
export function useViewer() {
  return useQuery({ queryKey: ["viewer"], queryFn: fetchViewer });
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
