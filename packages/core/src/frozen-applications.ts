import { and, eq, isNotNull, isNull, sql } from "drizzle-orm";
import type { Database, Tx } from "./db/client.ts";
import { applications, matches, type FrozenJobListing } from "./db/schema.ts";
import { sourcesOf } from "./job-listings.ts";
import { matchTabFields } from "./matches.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// An Application past Saved is frozen: it keeps its own copy of the Job Listing and the Match, as
// they were when it left Saved. Back at Saved it has no copy, so it shows them as they now are.

// Takes or drops the copy to suit the Application's Stage. Called after every Stage change edit, in
// its transaction.
export async function freezeToSuitStage(tx: Tx, viewer: Viewer, applicationId: string, now: Date) {
  const isThis = eq(applications.id, applicationId);
  const [app] = await tx.select().from(applications).where(isThis);
  if (app!.stage === "saved") {
    await tx
      .update(applications)
      .set({ frozenAt: null, frozenJobListing: null, frozenMatch: null })
      .where(isThis);
  } else if (!app!.frozenAt) {
    await tx
      .update(applications)
      .set({
        frozenAt: now,
        frozenJobListing: await copyJobListing(tx, viewer, app!.jobListingId),
        frozenMatch: await copyMatch(tx, viewer, app!.jobListingId),
      })
      .where(isThis);
  }
}

async function copyJobListing(tx: Tx, viewer: Viewer, id: string): Promise<FrozenJobListing> {
  const listings = viewerJobListings(tx, viewer, { includeHidden: true, closedToo: true });
  const [listing] = await tx
    .select({
      title: listings.title,
      companyName: listings.companyName,
      locationText: listings.locationText,
      workMode: listings.workMode,
      salaryText: listings.salaryText,
      description: listings.description,
      descriptionPasted: listings.descriptionPasted,
    })
    .from(listings)
    .where(eq(listings.id, id));
  const [source] = (await sourcesOf(tx, [id])).get(id) ?? [];
  return { ...listing!, url: source?.url ?? null };
}

async function copyMatch(tx: Tx, viewer: Viewer, id: string) {
  const [match] = await tx
    .select(matchTabFields)
    .from(matches)
    .where(and(eq(matches.userId, viewer.userId), eq(matches.jobListingId, id)));
  return match ?? null;
}

// Puts a description pasted after freezing into the copy, until there's a Match made from it.
export async function pasteIntoCopy(tx: Tx, viewer: Viewer, jobListingId: string, description: string) {
  const pasted = JSON.stringify({ description, descriptionPasted: true });
  await tx
    .update(applications)
    .set({ frozenJobListing: sql`${applications.frozenJobListing} || ${pasted}::jsonb` })
    .where(
      and(
        eq(applications.userId, viewer.userId),
        eq(applications.jobListingId, jobListingId),
        isNotNull(applications.frozenAt),
        isNull(applications.frozenMatch),
      ),
    );
}

// The description this viewer has for a Job Listing: their frozen copy's, if they have one.
export async function descriptionFor(db: Database | Tx, viewer: Viewer, jobListingId: string) {
  const listings = viewerJobListings(db, viewer, { includeHidden: true, closedToo: true });
  const [row] = await db
    .select({ description: listings.description, frozen: applications.frozenJobListing })
    .from(listings)
    .leftJoin(
      applications,
      and(eq(applications.jobListingId, listings.id), eq(applications.userId, viewer.userId)),
    )
    .where(eq(listings.id, jobListingId));
  return row && (row.frozen ?? row).description;
}
