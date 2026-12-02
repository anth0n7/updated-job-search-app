import { jobListingsResponse, startDemoResponse, viewerResponse, type JobListingTab } from "@ardua/shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";

async function request(path: string, init?: RequestInit): Promise<unknown> {
  const res = await fetch(path, { ...init, headers: { Accept: "application/json", ...init?.headers } });
  if (!res.ok) throw new Error(`Request failed with ${res.status}`);
  return res.json();
}

export async function fetchViewer() {
  return viewerResponse.parse(await request("/api/session")).viewer;
}

export async function fetchJobListings(tab: JobListingTab) {
  return jobListingsResponse.parse(await request(`/api/job-listings?tab=${tab}`));
}

export async function startDemo() {
  return startDemoResponse.parse(await request("/api/demo", { method: "POST" }));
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
