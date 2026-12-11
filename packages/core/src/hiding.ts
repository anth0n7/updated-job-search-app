import type { HiddenCompany, HiddenResponse } from "@ardua/shared";
import { and, desc, eq } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import { hiddenCompanies, hiddenJobListings } from "./db/schema.ts";
import { UUID } from "./job-listings.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// Hiding Job Listings and companies, each with an undo. viewerJobListings leaves out what's hidden.

// The Job Listing to hide, or null when the viewer may not see it.
async function find(db: Database, viewer: Viewer, id: string) {
  if (!UUID.test(id)) return null;
  const listings = viewerJobListings(db, viewer, { includeHidden: true, closedToo: true });
  const [row] = await db
    .select({ id: listings.id, companyName: listings.companyName })
    .from(listings)
    .where(eq(listings.id, id));
  return row ?? null;
}

// Hides a Job Listing. Returns false when the viewer may not see it.
export async function hideJobListing(
  db: Database,
  viewer: Viewer,
  jobListingId: string,
  now: Date,
): Promise<boolean> {
  if (!(await find(db, viewer, jobListingId))) return false;
  await db
    .insert(hiddenJobListings)
    .values({ userId: viewer.userId, jobListingId, hiddenAt: now })
    .onConflictDoNothing();
  return true;
}

// Returns false when the viewer hadn't hidden it.
export async function unhideJobListing(db: Database, viewer: Viewer, jobListingId: string): Promise<boolean> {
  if (!UUID.test(jobListingId)) return false;
  const deleted = await db
    .delete(hiddenJobListings)
    .where(and(eq(hiddenJobListings.userId, viewer.userId), eq(hiddenJobListings.jobListingId, jobListingId)))
    .returning({ id: hiddenJobListings.jobListingId });
  return deleted.length > 0;
}

// "Hide all jobs from <company>", given one of its Job Listings. Null when the viewer may not see
// that one. Hiding a company already hidden, by any spelling, returns the one there is.
export async function hideCompany(
  db: Database,
  viewer: Viewer,
  jobListingId: string,
  now: Date,
): Promise<HiddenCompany | null> {
  const listing = await find(db, viewer, jobListingId);
  if (!listing) return null;
  const [row] = await db
    .insert(hiddenCompanies)
    .values({ userId: viewer.userId, companyName: listing.companyName, hiddenAt: now })
    // An update, though it changes nothing, so the existing row is returned.
    .onConflictDoUpdate({
      target: [hiddenCompanies.userId, hiddenCompanies.normalizedCompanyName],
      set: { userId: viewer.userId },
    })
    .returning({ id: hiddenCompanies.id, companyName: hiddenCompanies.companyName });
  return row!;
}

// Returns false when it isn't one the viewer hid.
export async function unhideCompany(db: Database, viewer: Viewer, id: string): Promise<boolean> {
  if (!UUID.test(id)) return false;
  const deleted = await db
    .delete(hiddenCompanies)
    .where(and(eq(hiddenCompanies.userId, viewer.userId), eq(hiddenCompanies.id, id)))
    .returning({ id: hiddenCompanies.id });
  return deleted.length > 0;
}

// Everything the viewer has hidden, for Settings.
export async function listHidden(db: Database, viewer: Viewer): Promise<HiddenResponse> {
  const listings = viewerJobListings(db, viewer, { includeHidden: true, closedToo: true });
  const jobListings = await db
    .select({ id: listings.id, title: listings.title, companyName: listings.companyName })
    .from(hiddenJobListings)
    .innerJoin(listings, eq(listings.id, hiddenJobListings.jobListingId))
    .where(eq(hiddenJobListings.userId, viewer.userId))
    .orderBy(desc(hiddenJobListings.hiddenAt));
  const companies = await db
    .select({ id: hiddenCompanies.id, companyName: hiddenCompanies.companyName })
    .from(hiddenCompanies)
    .where(eq(hiddenCompanies.userId, viewer.userId))
    .orderBy(desc(hiddenCompanies.hiddenAt));
  return { jobListings, companies };
}
