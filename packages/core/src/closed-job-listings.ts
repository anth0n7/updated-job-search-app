import { and, eq, lte, notExists } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { applications, jobListings } from "./db/schema.ts";

const KEEP_CLOSED_MS = 30 * 24 * 60 * 60 * 1000;

// Deletes Job Listings closed for 30 days, with everyone's Matches and hides and where they were
// found (foreign keys cascade). One with an Application stays. Returns how many were deleted.
export async function deleteLongClosedJobListings(db: Database, now: Date): Promise<number> {
  const itsApplications = db
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.jobListingId, jobListings.id));
  const closedBy = new Date(now.getTime() - KEEP_CLOSED_MS);
  const deleted = await db
    .delete(jobListings)
    .where(and(lte(jobListings.closedAt, closedBy), notExists(itsApplications)))
    .returning({ id: jobListings.id });
  return deleted.length;
}
