import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import type { Database, Tx } from "./db/client.ts";
import { applications, matches, stageChanges, type FrozenJobListing } from "./db/schema.ts";
import { isFrozen } from "./is-frozen.ts";
import { sourcesOf } from "./job-listings.ts";
import { matchTabFields } from "./matches.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// An Application past Saved is frozen: it keeps its own copy of the Job Listing and the Match, as
// they were when it left Saved. Back at Saved it isn't frozen, so it shows them as they now are.
//
// Moving one back to Saved drops its copy. Correcting dates can also put it back at Saved, such as when
// Applied is dated before the Job Listing was saved here. Then the copy is set aside, neither shown nor
// changed, so that correcting the dates again brings it back.

// Takes or drops the copy to suit the Application's Stage. Called after every Stage change edit, in
// its transaction.
export async function freezeToSuitStage(tx: Tx, viewer: Viewer, applicationId: string, now: Date) {
  const isThis = eq(applications.id, applicationId);
  const [app] = await tx.select().from(applications).where(isThis);
  if (app!.stage === "saved") {
    if (await isSavedByDatesAlone(tx, applicationId)) return;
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

// Whether the current Stage, Saved, was recorded before a later Stage that's now dated earlier.
async function isSavedByDatesAlone(tx: Tx, applicationId: string): Promise<boolean> {
  const ofThis = eq(stageChanges.applicationId, applicationId);
  const [current] = await tx
    .select({ seq: stageChanges.seq })
    .from(stageChanges)
    .where(ofThis)
    .orderBy(desc(stageChanges.changedAt), desc(stageChanges.seq))
    .limit(1);
  const [recordedAfter] = await tx
    .select({ id: stageChanges.id })
    .from(stageChanges)
    .where(and(ofThis, gt(stageChanges.seq, current!.seq), ne(stageChanges.stage, "saved")))
    .limit(1);
  return !!recordedAfter;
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
        isFrozen,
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
      and(eq(applications.jobListingId, listings.id), eq(applications.userId, viewer.userId), isFrozen),
    )
    .where(eq(listings.id, jobListingId));
  return row && (row.frozen ?? row).description;
}
