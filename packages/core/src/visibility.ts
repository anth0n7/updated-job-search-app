import { and, eq, or, type SQL } from "drizzle-orm";
import { jobListings } from "./db/schema.ts";
import type { Viewer } from "./viewer.ts";

// The one rule for which Job Listings an account may see. Every query that reads
// Job Listings for an account filters with it:
// - fetched: everyone
// - hand-added: only the User who added it
// - sample: only Demo Accounts, so real Users never see fictional companies
export function visibleTo(viewer: Viewer): SQL {
  const conditions = [
    eq(jobListings.kind, "fetched"),
    and(eq(jobListings.kind, "hand_added"), eq(jobListings.ownerUserId, viewer.userId)),
  ];
  if (viewer.kind === "demo") conditions.push(eq(jobListings.kind, "sample"));
  return or(...conditions)!;
}
