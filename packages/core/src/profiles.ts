import { isDeepStrictEqual } from "node:util";
import type {
  FactKind,
  ParsedFact,
  Preferences,
  Profile,
  ProfileChange,
  ResumeParse,
  SetupProfile,
} from "@ardua/shared";
import { factKinds, PROFILE_ENTRY_LIMITS } from "@ardua/shared";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { lockAccount } from "./accounts.ts";
import type { Database, Tx } from "./db/client.ts";
import {
  certifications,
  educationEntries,
  experienceEntries,
  matches,
  profiles,
  projects,
  resumes,
  skills,
} from "./db/schema.ts";
import { experienceYears } from "./experience-years.ts";
import { markForRescoring } from "./matches.ts";
import { letsMoreThrough } from "./profile-filter.ts";
import { setPrimaryResume } from "./primary-resume.ts";
import { profileChanges } from "./profile-changes.ts";
import { savedRedactedText } from "./redact.ts";
import { quoteAppears } from "./verify-quote.ts";
import type { Viewer } from "./viewer.ts";

// The Profile: one profiles row of preferences per User, and a table per kind of fact.
// Every function here takes the Viewer and touches only that account's rows: a fact id that
// belongs to another account reads as not found.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Each kind of fact: its table, and how an entry as sent becomes a row.
const FACTS = {
  experience: {
    table: experienceEntries,
    toRow: ({ kind, ...e }: ParsedFact<"experience">) => ({ ...e, entryKind: kind }),
  },
  education: { table: educationEntries, toRow: (e: ParsedFact<"education">) => e },
  certifications: { table: certifications, toRow: (e: ParsedFact<"certifications">) => e },
  skills: { table: skills, toRow: (e: ParsedFact<"skills">) => e },
  projects: { table: projects, toRow: (e: ParsedFact<"projects">) => e },
} as const;

// What the viewer is looking for, or null before setup.
export async function getPreferences(db: Database | Tx, viewer: Viewer): Promise<Preferences | null> {
  const [prefs] = await db.select().from(profiles).where(eq(profiles.userId, viewer.userId));
  if (!prefs) return null;
  return {
    homeCity: prefs.homeCity,
    homeState: prefs.homeState as Preferences["homeState"],
    targetTitles: prefs.targetTitles,
    level: prefs.level as Preferences["level"],
    workModes: prefs.workModes as Preferences["workModes"],
    acceptablePlaces: prefs.acceptablePlaces,
    relatedRolesAllowed: prefs.relatedRolesAllowed,
    employmentTypes: prefs.employmentTypes as Preferences["employmentTypes"],
  };
}

// The viewer's Profile with its years worked out, or null before setup.
export async function getProfile(db: Database | Tx, viewer: Viewer, now: Date): Promise<Profile | null> {
  const userId = viewer.userId;
  const preferences = await getPreferences(db, viewer);
  if (!preferences) return null;

  // Experience and education newest first; the other lists by name.
  const experience = await db
    .select()
    .from(experienceEntries)
    .where(eq(experienceEntries.userId, userId))
    .orderBy(desc(experienceEntries.startDate), asc(experienceEntries.id));
  const education = await db
    .select()
    .from(educationEntries)
    .where(eq(educationEntries.userId, userId))
    .orderBy(sql`${educationEntries.endDate} desc nulls first`, asc(educationEntries.id));
  const certs = await db
    .select()
    .from(certifications)
    .where(eq(certifications.userId, userId))
    .orderBy(asc(certifications.name), asc(certifications.id));
  const skillRows = await db
    .select()
    .from(skills)
    .where(eq(skills.userId, userId))
    .orderBy(asc(skills.name), asc(skills.id));
  const projectRows = await db
    .select()
    .from(projects)
    .where(eq(projects.userId, userId))
    .orderBy(asc(projects.name), asc(projects.id));

  const experienceFacts = experience.map((e) => ({
    id: e.id,
    quote: e.quote,
    title: e.title,
    organization: e.organization,
    field: e.field,
    kind: e.entryKind as Profile["experience"][number]["kind"],
    startDate: e.startDate,
    endDate: e.endDate,
    partTime: e.partTime,
  }));

  return {
    preferences,
    experience: experienceFacts,
    education: education.map((e) => ({
      id: e.id,
      quote: e.quote,
      school: e.school,
      credential: e.credential,
      field: e.field,
      endDate: e.endDate,
    })),
    certifications: certs.map((c) => ({
      id: c.id,
      quote: c.quote,
      name: c.name,
      issuer: c.issuer,
      earnedDate: c.earnedDate,
    })),
    skills: skillRows.map((s) => ({ id: s.id, quote: s.quote, name: s.name })),
    projects: projectRows.map((p) => ({
      id: p.id,
      quote: p.quote,
      name: p.name,
      description: p.description,
    })),
    years: experienceYears(experienceFacts, now),
  };
}

export async function hasProfile(db: Database, userId: string): Promise<boolean> {
  const [row] = await db
    .select({ userId: profiles.userId })
    .from(profiles)
    .where(eq(profiles.userId, userId));
  return !!row;
}

// Why a Profile edit was refused. no_profile: setup isn't finished. already_set_up: setup
// was finished before. not_found: the fact isn't the viewer's. resume_not_found: the Resume isn't
// the viewer's. limit: PROFILE_ENTRY_LIMITS. For updating from a Resume, not_read: the AI hasn't read
// it. already_used: the Profile was updated from it before. not_in_demo: Demo Accounts can't.
export type ProfileRefusal =
  | "no_profile"
  | "already_set_up"
  | "not_found"
  | "resume_not_found"
  | "limit"
  | "not_read"
  | "already_used"
  | "not_in_demo";
// scoreNow: what's looked for changed, so the newest Job Listings are scored without waiting for a
// batch.
export type ProfileResult =
  { ok: true; profile: Profile; scoreNow: boolean } | { ok: false; refusal: ProfileRefusal };

class Refused extends Error {
  readonly refusal: ProfileRefusal;
  constructor(refusal: ProfileRefusal) {
    super(refusal);
    this.refusal = refusal;
  }
}

// Runs `work` in one transaction holding the viewer's account row locked (so entry counts
// stay exact under concurrent requests), then answers with the Profile as it now stands. `work`
// returns true when the newest Job Listings are to be scored right away.
async function inTransaction(
  db: Database,
  viewer: Viewer,
  now: Date,
  work: (tx: Tx) => Promise<boolean | void>,
): Promise<ProfileResult> {
  try {
    return await db.transaction(async (tx) => {
      await lockAccount(tx, viewer.userId);
      const scoreNow = (await work(tx)) === true;
      return { ok: true as const, profile: (await getProfile(tx, viewer, now))!, scoreNow };
    });
  } catch (err) {
    if (err instanceof Refused) return { ok: false, refusal: err.refusal };
    throw err;
  }
}

// Setup's Save Profile: the preferences and any entries, all at once. Only once per account;
// after that the Profile page edits it. An entry keeps its quote only if the Resume has it.
export async function setUpProfile(
  db: Database,
  viewer: Viewer,
  input: SetupProfile,
  now: Date,
): Promise<ProfileResult> {
  const prefs: Preferences = {
    homeCity: input.homeCity,
    homeState: input.homeState,
    targetTitles: input.targetTitles,
    level: input.level,
    workModes: input.workModes,
    acceptablePlaces: input.acceptablePlaces,
    relatedRolesAllowed: input.relatedRolesAllowed,
    employmentTypes: input.employmentTypes,
  };
  return inTransaction(db, viewer, now, async (tx) => {
    const inserted = await tx
      .insert(profiles)
      .values({ userId: viewer.userId, ...prefs, updatedAt: now })
      .onConflictDoNothing()
      .returning({ userId: profiles.userId });
    if (inserted.length === 0) throw new Refused("already_set_up");
    const resumeText = input.resumeId ? await reviewedResume(tx, viewer, input.resumeId, now) : "";
    for (const kind of factKinds) {
      const entries: ({ quote: string | null } & Record<string, unknown>)[] = input[kind];
      if (entries.length === 0) continue;
      const { table, toRow } = factTable(kind);
      await tx.insert(table).values(
        entries.map(({ quote, ...entry }) => {
          const found = quote !== null && quoteAppears(quote, resumeText);
          const source = found ? { quote, resumeId: input.resumeId } : {};
          return { userId: viewer.userId, ...toRow(entry), ...source };
        }),
      );
    }
    // The first Job Listings worth scoring.
    return true;
  });
}

// The Resume a Profile was set up from: it becomes the Primary Resume, and is marked as used if the
// AI read it. Returns the text its quotes come from.
async function reviewedResume(tx: Tx, viewer: Viewer, resumeId: string, now: Date): Promise<string> {
  const own = eq(resumes.userId, viewer.userId);
  const [resume] = await tx
    .select({ redactedText: resumes.redactedText, parseStatus: resumes.parseStatus })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), own));
  if (!resume) throw new Refused("resume_not_found");
  await setPrimaryResume(tx, viewer.userId, resumeId);
  if (resume.parseStatus === "parsed") {
    await tx.update(resumes).set({ profileUpdatedAt: now }).where(eq(resumes.id, resumeId));
  }
  return savedRedactedText(resume, viewer.name);
}

// The kinds of fact seen through one shape, for code that handles every kind alike.
type FactTable = {
  table: typeof skills;
  toRow: (entry: unknown) => Omit<typeof skills.$inferInsert, "userId">;
};

const factTable = (kind: FactKind) => FACTS[kind] as unknown as FactTable;

// Marks the Profile changed, refusing when setup isn't finished. Every Match is judged from it, so
// they all need scoring again. A Demo Account's aren't, so each is marked as scored before it.
// They're scored again in the next batch, not right away: editing Profile facts one by one
// would use up the day's right-away scoring. Only what's looked for scores right away
// (savePreferences).
async function touchProfile(tx: Tx, viewer: Viewer, now: Date) {
  const touched = await tx
    .update(profiles)
    .set({ updatedAt: now })
    .where(eq(profiles.userId, viewer.userId))
    .returning({ userId: profiles.userId });
  if (touched.length === 0) throw new Refused("no_profile");
  if (viewer.kind === "demo") {
    await tx
      .update(matches)
      .set({ scoredBeforeProfileChange: true })
      .where(eq(matches.userId, viewer.userId));
  } else {
    await markForRescoring(tx, viewer.userId);
  }
}

// Replaces what the viewer is looking for.
export async function savePreferences(
  db: Database,
  viewer: Viewer,
  prefs: Preferences,
  now: Date,
): Promise<ProfileResult> {
  return inTransaction(db, viewer, now, async (tx) => {
    const before = await getPreferences(tx, viewer);
    // Saved without changing anything.
    if (isDeepStrictEqual(before, prefs)) return false;
    await touchProfile(tx, viewer, now);
    await tx.update(profiles).set(prefs).where(eq(profiles.userId, viewer.userId));
    // Job Listings it used to leave out may now be worth scoring.
    return letsMoreThrough(before!, prefs);
  });
}

// Adds one entry, added by hand (no quote, no Resume).
export async function addFact<K extends FactKind>(
  db: Database,
  viewer: Viewer,
  kind: K,
  entry: ParsedFact<K>,
  now: Date,
): Promise<ProfileResult> {
  const { table, toRow } = factTable(kind);
  return inTransaction(db, viewer, now, async (tx) => {
    await touchProfile(tx, viewer, now);
    await refuseOverLimit(tx, viewer, kind, 1);
    await tx.insert(table).values({ userId: viewer.userId, ...toRow(entry) });
  });
}

async function refuseOverLimit(tx: Tx, viewer: Viewer, kind: FactKind, adding: number) {
  const { table } = factTable(kind);
  const [row] = await tx.select({ n: count() }).from(table).where(eq(table.userId, viewer.userId));
  if (row!.n + adding > PROFILE_ENTRY_LIMITS[kind]) throw new Refused("limit");
}

// Updating the Profile from a later Resume ----------------------------------------

// What the AI read from a Resume that the Profile hasn't been updated from yet.
async function unusedParse(tx: Database | Tx, viewer: Viewer, resumeId: string): Promise<ResumeParse> {
  if (viewer.kind === "demo") throw new Refused("not_in_demo");
  if (!UUID.test(resumeId)) throw new Refused("not_found");
  const [resume] = await tx
    .select({ parse: resumes.parse, profileUpdatedAt: resumes.profileUpdatedAt })
    .from(resumes)
    .where(and(eq(resumes.id, resumeId), eq(resumes.userId, viewer.userId)));
  if (!resume) throw new Refused("not_found");
  if (resume.profileUpdatedAt) throw new Refused("already_used");
  if (!resume.parse) throw new Refused("not_read");
  return resume.parse;
}

export type ChangesResult = { ok: true; changes: ProfileChange[] } | { ok: false; refusal: ProfileRefusal };

// What updating the Profile from this Resume would add and change, for the User to choose from.
export async function listProfileChanges(
  db: Database,
  viewer: Viewer,
  resumeId: string,
  now: Date,
): Promise<ChangesResult> {
  try {
    const parse = await unusedParse(db, viewer, resumeId);
    const profile = await getProfile(db, viewer, now);
    if (!profile) return { ok: false, refusal: "no_profile" };
    const changes = profileChanges(parse, profile).map(({ factId: _factId, ...change }) => change);
    return { ok: true, changes };
  } catch (err) {
    if (err instanceof Refused) return { ok: false, refusal: err.refusal };
    throw err;
  }
}

// Makes the changes the User accepted, by id, and marks the Resume as used: this happens once. They're
// worked out again, so one the Profile has meanwhile caught up with does nothing.
export async function updateProfileFromResume(
  db: Database,
  viewer: Viewer,
  resumeId: string,
  accept: string[],
  now: Date,
): Promise<ProfileResult> {
  return inTransaction(db, viewer, now, async (tx) => {
    const parse = await unusedParse(tx, viewer, resumeId);
    await touchProfile(tx, viewer, now);
    const changes = profileChanges(parse, (await getProfile(tx, viewer, now))!);
    const accepted = changes.filter((change) => accept.includes(change.id));
    for (const { kind, entry, quote, factId } of accepted) {
      const { table, toRow } = factTable(kind);
      const row = { ...toRow(entry), quote, resumeId };
      if (factId) {
        await tx
          .update(table)
          .set(row)
          .where(and(eq(table.id, factId), eq(table.userId, viewer.userId)));
      } else {
        await refuseOverLimit(tx, viewer, kind, 1);
        await tx.insert(table).values({ userId: viewer.userId, ...row });
      }
    }
    await tx.update(resumes).set({ profileUpdatedAt: now }).where(eq(resumes.id, resumeId));
  });
}

// Replaces one entry's words. Its quote and Resume stay: they show where it first came from.
export async function editFact<K extends FactKind>(
  db: Database,
  viewer: Viewer,
  kind: K,
  id: string,
  entry: ParsedFact<K>,
  now: Date,
): Promise<ProfileResult> {
  if (!UUID.test(id)) return { ok: false, refusal: "not_found" };
  const { table, toRow } = factTable(kind);
  return inTransaction(db, viewer, now, async (tx) => {
    await touchProfile(tx, viewer, now);
    const updated = await tx
      .update(table)
      .set(toRow(entry))
      .where(and(eq(table.id, id), eq(table.userId, viewer.userId)))
      .returning({ id: table.id });
    if (updated.length === 0) throw new Refused("not_found");
  });
}

export async function deleteFact(
  db: Database,
  viewer: Viewer,
  kind: FactKind,
  id: string,
  now: Date,
): Promise<ProfileResult> {
  if (!UUID.test(id)) return { ok: false, refusal: "not_found" };
  const { table } = factTable(kind);
  return inTransaction(db, viewer, now, async (tx) => {
    await touchProfile(tx, viewer, now);
    const deleted = await tx
      .delete(table)
      .where(and(eq(table.id, id), eq(table.userId, viewer.userId)))
      .returning({ id: table.id });
    if (deleted.length === 0) throw new Refused("not_found");
  });
}
