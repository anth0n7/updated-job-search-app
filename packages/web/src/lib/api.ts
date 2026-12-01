import { jobListingsResponse, type JobListingTab } from "@ardua/shared";

async function getJson(path: string): Promise<unknown> {
  const res = await fetch(path, { headers: { Accept: "application/json" } });
  if (!res.ok) throw new Error(`Request failed with ${res.status}`);
  return res.json();
}

export async function fetchJobListings(tab: JobListingTab) {
  return jobListingsResponse.parse(await getJson(`/api/job-listings?tab=${tab}`));
}
