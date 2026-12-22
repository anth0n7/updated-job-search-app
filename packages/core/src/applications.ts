import type {
  ApplicationDetails,
  ApplicationRow,
  HandAddedJobListingInput,
  MatchLabel,
  Stage,
  TimelineEntry,
} from "@ardua/shared";
import { and, asc, count, desc, eq, sql, type SQL } from "drizzle-orm";
import type { PgTable } from "drizzle-orm/pg-core";
import type { Database, Tx } from "./db/client.ts";
import {
  applicationNotes,
  applications,
  matches,
  resumes,
  stageChanges,
  users,
  type FrozenJobListing,
} from "./db/schema.ts";
import { countHandAdded, deleteIfHandAdded, insertHandAddedJobListing } from "./hand-added-job-listings.ts";
import { freezeToSuitStage } from "./frozen-applications.ts";
import { isFrozen } from "./is-frozen.ts";
import { changedSince } from "./job-listings.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// Applications: one per User and Job Listing, moved through Stages, with dated notes.
// Every function here takes the Viewer and touches only that account's rows: an id that
// belongs to another account reads as not found.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Saves a Job Listing the viewer may see as an Application at Stage Saved. Saving one
// that's already saved returns the existing Application (created: false). Refused as
// not_found when the Job Listing isn't one this viewer may see.
export async function saveApplication(
  db: Database,
  viewer: Viewer,
  jobListingId: string,
  now: Date,
): Promise<EditResult & { created?: boolean }> {
  let created = false;
  const result = await inTransaction(db, viewer, async (tx) => {
    const listings = viewerJobListings(tx, viewer, { includeHidden: true, closedToo: true });
    const [visible] = await tx
      .select({ id: listings.id })
      .from(listings)
      .where(eq(listings.id, jobListingId));
    if (!visible) throw new Refused("not_found");
    await lockAccount(tx, viewer);
    const [existing] = await tx
      .select({ id: applications.id })
      .from(applications)
      .where(and(eq(applications.userId, viewer.userId), eq(applications.jobListingId, jobListingId)));
    if (existing) return existing.id;
    await checkDemoLimit(viewer, "applications", () =>
      countRows(tx, applications, eq(applications.userId, viewer.userId)),
    );
    created = true;
    return startApplication(tx, viewer, jobListingId, now);
  });
  return result.ok ? { ...result, created } : result;
}

// A new Application at Stage Saved, with its first Stage change.
async function startApplication(tx: Tx, viewer: Viewer, jobListingId: string, now: Date): Promise<string> {
  const [app] = await tx
    .insert(applications)
    .values({ userId: viewer.userId, jobListingId, stage: "saved", createdAt: now, updatedAt: now })
    .returning({ id: applications.id });
  await tx.insert(stageChanges).values({ applicationId: app!.id, stage: "saved", changedAt: now });
  return app!.id;
}

// One of the viewer's Applications, for the Application tab. Null when it isn't theirs.
export async function getApplication(
  db: Database | Tx,
  viewer: Viewer,
  id: string,
): Promise<ApplicationDetails | null> {
  if (!UUID.test(id)) return null;
  const [app] = await db
    .select()
    .from(applications)
    .where(and(eq(applications.id, id), eq(applications.userId, viewer.userId)));
  if (!app) return null;

  const changes = await db
    .select()
    .from(stageChanges)
    .where(eq(stageChanges.applicationId, id))
    .orderBy(asc(stageChanges.changedAt), asc(stageChanges.seq));
  const notes = await db
    .select()
    .from(applicationNotes)
    .where(eq(applicationNotes.applicationId, id))
    .orderBy(asc(applicationNotes.notedAt));
  const ownResumes = await db
    .select({ id: resumes.id, fileName: resumes.fileName })
    .from(resumes)
    .where(eq(resumes.userId, viewer.userId))
    .orderBy(asc(resumes.createdAt));

  const timeline: (TimelineEntry & { date: Date })[] = [
    ...changes.map((c) => ({ kind: "stage" as const, id: c.id, stage: c.stage, at: "", date: c.changedAt })),
    ...notes.map((n) => ({ kind: "note" as const, id: n.id, body: n.body, at: "", date: n.notedAt })),
  ];
  // A stable sort: on the same date, Stage changes come before notes.
  timeline.sort((a, b) => a.date.getTime() - b.date.getTime());

  return {
    id: app.id,
    jobListingId: app.jobListingId,
    stage: app.stage,
    resumeSentId: app.resumeSentId,
    resumes: ownResumes,
    handAdded: await isHandAdded(db, viewer, app.jobListingId),
    timeline: timeline.map(({ date, ...entry }) => ({ ...entry, at: date.toISOString() })),
  };
}

async function isHandAdded(db: Database | Tx, viewer: Viewer, jobListingId: string): Promise<boolean> {
  const listings = viewerJobListings(db, viewer, { includeHidden: true });
  const [row] = await db.select({ kind: listings.kind }).from(listings).where(eq(listings.id, jobListingId));
  return row?.kind === "hand_added";
}

// The viewer's Application row, locked for the rest of the transaction. Null when it isn't theirs.
async function lockOwn(tx: Tx, viewer: Viewer, id: string) {
  if (!UUID.test(id)) return null;
  const [app] = await tx
    .select({ id: applications.id })
    .from(applications)
    .where(and(eq(applications.id, id), eq(applications.userId, viewer.userId)))
    .for("update");
  return app ?? null;
}

// The current Stage is the latest dated Stage change; among changes dated the same
// moment, the one recorded last. Called after every Stage change edit, in its transaction.
async function syncCurrentStage(tx: Tx, viewer: Viewer, applicationId: string, now: Date) {
  const [latest] = await tx
    .select({ stage: stageChanges.stage })
    .from(stageChanges)
    .where(eq(stageChanges.applicationId, applicationId))
    .orderBy(desc(stageChanges.changedAt), desc(stageChanges.seq))
    .limit(1);
  await tx
    .update(applications)
    .set({ stage: latest!.stage, updatedAt: now })
    .where(eq(applications.id, applicationId));
  await freezeToSuitStage(tx, viewer, applicationId, now);
}

// Why an edit was refused. not_found: the Application (or the Stage change or note
// edited) isn't the viewer's. resume_not_found: the Resume isn't the viewer's.
// limit: a row count cap (see DEMO_ROW_LIMITS). future_date: a Stage change dated after
// now, which would stay the current Stage whatever the User picked next.
export type EditRefusal = "not_found" | "resume_not_found" | "limit" | "future_date";
export type EditResult = { ok: true; application: ApplicationDetails } | { ok: false; refusal: EditRefusal };

const refuse = (refusal: EditRefusal): EditResult => ({ ok: false, refusal });

// How many rows each Demo Account may have, checked by the server on every edit that adds
// one. Real Users aren't capped here.
export const DEMO_ROW_LIMITS = {
  applications: 100,
  handAddedJobListings: 20,
  notesPerApplication: 30,
  stageChangesPerApplication: 30,
  savedSearches: 20,
} as const;

// Thrown inside a transaction to roll it back with a refusal.
class Refused extends Error {
  readonly refusal: EditRefusal;
  constructor(refusal: EditRefusal) {
    super(refusal);
    this.refusal = refusal;
  }
}

// Runs `work` in one transaction and answers with the Application whose id it returns.
// `work` throws Refused to roll back with a refusal.
async function inTransaction(
  db: Database,
  viewer: Viewer,
  work: (tx: Tx) => Promise<string>,
): Promise<EditResult> {
  try {
    const application = await db.transaction(
      async (tx) => (await getApplication(tx, viewer, await work(tx)))!,
    );
    return { ok: true, application };
  } catch (err) {
    if (err instanceof Refused) return refuse(err.refusal);
    throw err;
  }
}

// Runs an edit on one of the viewer's Applications, holding its row locked. The edit
// returns a refusal to stop and roll back.
function editApplication(
  db: Database,
  viewer: Viewer,
  id: string,
  edit: (tx: Tx, applicationId: string) => Promise<EditRefusal | void>,
): Promise<EditResult> {
  return inTransaction(db, viewer, async (tx) => {
    const app = await lockOwn(tx, viewer, id);
    if (!app) throw new Refused("not_found");
    const refusal = await edit(tx, app.id);
    if (refusal) throw new Refused(refusal);
    return app.id;
  });
}

// Holds the viewer's account row for the rest of the transaction, so per-account row
// counts stay exact under concurrent requests.
async function lockAccount(tx: Tx, viewer: Viewer) {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, viewer.userId)).for("update");
}

async function countRows(tx: Tx, table: PgTable, where: SQL): Promise<number> {
  const [row] = await tx.select({ n: count() }).from(table).where(where);
  return row!.n;
}

// Refuses with "limit" when a Demo Account already has as many rows as DEMO_ROW_LIMITS allows.
async function checkDemoLimit(
  viewer: Viewer,
  limit: keyof typeof DEMO_ROW_LIMITS,
  current: () => Promise<number>,
) {
  if (viewer.kind === "demo" && (await current()) >= DEMO_ROW_LIMITS[limit]) throw new Refused("limit");
}

// Moves an Application to a Stage, dated `at` (now by default). Any order is allowed.
export async function addStageChange(
  db: Database,
  viewer: Viewer,
  id: string,
  change: { stage: Stage; at?: Date },
  now: Date,
): Promise<EditResult> {
  if (change.at && change.at > now) return refuse("future_date");
  return editApplication(db, viewer, id, async (tx, applicationId) => {
    await checkDemoLimit(viewer, "stageChangesPerApplication", () =>
      countRows(tx, stageChanges, eq(stageChanges.applicationId, applicationId)),
    );
    await tx.insert(stageChanges).values({ applicationId, stage: change.stage, changedAt: change.at ?? now });
    await syncCurrentStage(tx, viewer, applicationId, now);
  });
}

// Corrects a Stage change's Stage or date.
export async function editStageChange(
  db: Database,
  viewer: Viewer,
  id: string,
  changeId: string,
  edit: { stage?: Stage; at?: Date },
  now: Date,
): Promise<EditResult> {
  if (!UUID.test(changeId)) return refuse("not_found");
  if (edit.at && edit.at > now) return refuse("future_date");
  return editApplication(db, viewer, id, async (tx, applicationId) => {
    const updated = await tx
      .update(stageChanges)
      .set({ stage: edit.stage, changedAt: edit.at })
      .where(and(eq(stageChanges.id, changeId), eq(stageChanges.applicationId, applicationId)))
      .returning({ id: stageChanges.id });
    if (updated.length === 0) return "not_found";
    await syncCurrentStage(tx, viewer, applicationId, now);
  });
}

// Adds a dated note (now by default).
export async function addNote(
  db: Database,
  viewer: Viewer,
  id: string,
  note: { body: string; at?: Date },
  now: Date,
): Promise<EditResult> {
  return editApplication(db, viewer, id, async (tx, applicationId) => {
    await checkDemoLimit(viewer, "notesPerApplication", () =>
      countRows(tx, applicationNotes, eq(applicationNotes.applicationId, applicationId)),
    );
    await tx.insert(applicationNotes).values({ applicationId, body: note.body, notedAt: note.at ?? now });
    await touch(tx, applicationId, now);
  });
}

// Corrects a note's words or date.
export async function editNote(
  db: Database,
  viewer: Viewer,
  id: string,
  noteId: string,
  edit: { body?: string; at?: Date },
  now: Date,
): Promise<EditResult> {
  if (!UUID.test(noteId)) return refuse("not_found");
  return editApplication(db, viewer, id, async (tx, applicationId) => {
    const updated = await tx
      .update(applicationNotes)
      .set({ body: edit.body, notedAt: edit.at })
      .where(and(eq(applicationNotes.id, noteId), eq(applicationNotes.applicationId, applicationId)))
      .returning({ id: applicationNotes.id });
    if (updated.length === 0) return "not_found";
    await touch(tx, applicationId, now);
  });
}

export async function deleteNote(
  db: Database,
  viewer: Viewer,
  id: string,
  noteId: string,
  now: Date,
): Promise<EditResult> {
  if (!UUID.test(noteId)) return refuse("not_found");
  return editApplication(db, viewer, id, async (tx, applicationId) => {
    const deleted = await tx
      .delete(applicationNotes)
      .where(and(eq(applicationNotes.id, noteId), eq(applicationNotes.applicationId, applicationId)))
      .returning({ id: applicationNotes.id });
    if (deleted.length === 0) return "not_found";
    await touch(tx, applicationId, now);
  });
}

// Records which of the viewer's Resumes was sent; null clears it.
export async function setResumeSent(
  db: Database,
  viewer: Viewer,
  id: string,
  resumeSentId: string | null,
  now: Date,
): Promise<EditResult> {
  return editApplication(db, viewer, id, async (tx, applicationId) => {
    if (resumeSentId) {
      const [own] = await tx
        .select({ id: resumes.id })
        .from(resumes)
        .where(and(eq(resumes.id, resumeSentId), eq(resumes.userId, viewer.userId)));
      if (!own) return "resume_not_found";
    }
    await tx
      .update(applications)
      .set({ resumeSentId, updatedAt: now })
      .where(eq(applications.id, applicationId));
  });
}

async function touch(tx: Tx, applicationId: string, now: Date) {
  await tx.update(applications).set({ updatedAt: now }).where(eq(applications.id, applicationId));
}

// The Applications page: every Application the viewer has, most recently changed first. Hiding a
// Job Listing doesn't hide its Application. A frozen one shows its own copies.
export async function listApplications(db: Database, viewer: Viewer): Promise<ApplicationRow[]> {
  const listings = viewerJobListings(db, viewer, { includeHidden: true, closedToo: true });
  const lastNote = sql<string | null>`(
    select ${applicationNotes.body} from ${applicationNotes}
    where ${applicationNotes.applicationId} = ${applications.id}
    order by ${applicationNotes.notedAt} desc limit 1)`;
  const rows = await db
    .select({
      id: applications.id,
      stage: applications.stage,
      updatedAt: applications.updatedAt,
      jobListing: {
        id: listings.id,
        kind: listings.kind,
        title: listings.title,
        companyName: listings.companyName,
        companyDomain: listings.companyDomain,
        locationText: listings.locationText,
        closedAt: listings.closedAt,
        wordingChangedAt: listings.wordingChangedAt,
      },
      frozenAt: sql<Date | null>`case when ${isFrozen} then ${applications.frozenAt} end`.mapWith(
        applications.frozenAt,
      ),
      frozen: sql<Pick<FrozenJobListing, "title" | "companyName" | "locationText"> | null>`(
        case when ${isFrozen} then jsonb_build_object(
          'title', ${applications.frozenJobListing}->'title',
          'companyName', ${applications.frozenJobListing}->'companyName',
          'locationText', ${applications.frozenJobListing}->'locationText') end)`,
      matchLabel: sql<MatchLabel | null>`coalesce(case when ${isFrozen} then ${applications.frozenMatch}->>'label' end, ${matches.label}::text)`,
      lastNote,
    })
    .from(applications)
    .innerJoin(listings, eq(listings.id, applications.jobListingId))
    .leftJoin(matches, and(eq(matches.jobListingId, listings.id), eq(matches.userId, viewer.userId)))
    .where(eq(applications.userId, viewer.userId))
    .orderBy(desc(applications.updatedAt));

  return rows.map(({ updatedAt, frozenAt, frozen, jobListing, ...row }) => {
    const { kind, closedAt, wordingChangedAt, ...current } = jobListing;
    return {
      ...row,
      updatedAt: updatedAt.toISOString(),
      jobListing: {
        ...current,
        ...frozen,
        handAdded: kind === "hand_added",
        closedAt: closedAt?.toISOString() ?? null,
        listingChangedAt: changedSince(frozenAt, wordingChangedAt),
      },
    };
  });
}

// "Add a job you found elsewhere": a hand-added Job Listing only this viewer can see, and
// its Application at Stage Saved.
export async function addFoundElsewhere(
  db: Database,
  viewer: Viewer,
  listing: HandAddedJobListingInput,
  now: Date,
): Promise<EditResult> {
  return inTransaction(db, viewer, async (tx) => {
    await lockAccount(tx, viewer);
    await checkDemoLimit(viewer, "handAddedJobListings", () => countHandAdded(tx, viewer.userId));
    await checkDemoLimit(viewer, "applications", () =>
      countRows(tx, applications, eq(applications.userId, viewer.userId)),
    );
    const jobListingId = await insertHandAddedJobListing(tx, viewer.userId, listing, now);
    return startApplication(tx, viewer, jobListingId, now);
  });
}

// Deletes one of the viewer's Applications with its Stage changes and notes. A hand-added
// Job Listing goes with it, since nothing else could reach it. Null when it isn't theirs.
export async function deleteApplication(
  db: Database,
  viewer: Viewer,
  id: string,
): Promise<{ deletedJobListing: boolean } | null> {
  return db.transaction(async (tx) => {
    if (!(await lockOwn(tx, viewer, id))) return null;
    const [deleted] = await tx
      .delete(applications)
      .where(eq(applications.id, id))
      .returning({ jobListingId: applications.jobListingId });
    return { deletedJobListing: await deleteIfHandAdded(tx, viewer.userId, deleted!.jobListingId) };
  });
}
