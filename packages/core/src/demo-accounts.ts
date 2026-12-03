import { LIVE_MATCHES_PER_DEMO } from "@ardua/shared";
import { and, count, eq, gt, lt, lte, ne, sql } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import {
  aiUsage,
  applicationNotes,
  applications,
  demoIpCounts,
  educationEntries,
  experienceEntries,
  jobListings,
  matches,
  profiles,
  projects,
  resumes,
  savedSearches,
  skills,
  stageChanges,
  users,
} from "./db/schema.ts";
import { SAMPLE_JOB_LISTINGS, type SampleListing } from "./demo-seed/sample-job-listings.ts";
import * as sample from "./demo-seed/sample-user.ts";
import { matchSortColumns } from "./match-sort.ts";
import type { Viewer } from "./viewer.ts";

export const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;

export const DEMO_CREATION_LIMITS = {
  perAddressPerHour: 5,
  active: 200,
  // How long demo IP counts are kept.
  keepAddressCountsMs: 48 * 60 * 60 * 1000,
};

// The fictional junior developer every Demo Account starts as.
export const DEMO_USER_NAME = "Sam Rivera";

type Tx = Parameters<Parameters<Database["transaction"]>[0]>[0];

const HOUR_MS = 60 * 60 * 1000;
const hoursAgo = (now: Date, h: number) => new Date(now.getTime() - h * HOUR_MS);
const daysAgo = (now: Date, d: number) => hoursAgo(now, d * 24);

// Sample Job Listings are shared by every Demo Account, so their stored dates can't be
// relative to any one account. They're stored relative to this fixed anchor instead,
// and the Jobs feed shifts them to each Demo Account's own creation time when it reads them.
export const SAMPLE_DATES_ANCHOR = new Date("2026-01-01T00:00:00Z");

// Writes the shared sample Job Listings. Fixed ids make this an update after the
// first time, which keeps the set in step with the seed file; the update never
// changes what another Demo Account sees, because the dates are fixed.
async function upsertSampleJobListings(tx: Tx) {
  const rows = Object.values(SAMPLE_JOB_LISTINGS).map((l: SampleListing) => ({
    id: l.id,
    kind: "sample" as const,
    ownerUserId: null,
    title: l.title,
    companyName: l.companyName,
    companyDomain: null,
    locationText: l.locationText,
    workMode: l.workMode,
    salaryText: l.salaryText,
    description: l.description,
    postedAt: hoursAgo(SAMPLE_DATES_ANCHOR, l.postedHoursAgo),
  }));
  for (const row of rows) {
    const { id: _id, ...rest } = row;
    await tx.insert(jobListings).values(row).onConflictDoUpdate({ target: jobListings.id, set: rest });
  }
}

// Gives a new Demo Account its own copy of the sample User's personal rows:
// Profile, Primary Resume, Saved Searches, hand-added Job Listings, Applications,
// and the stored Matches from the sample data. Every date is relative to `now`.
export async function copyDemoSeed(db: Database, userId: string, now: Date): Promise<void> {
  await db.transaction(async (tx) => {
    await upsertSampleJobListings(tx);
    await seedPersonalRows(tx, userId, now);
  });
}

// The Demo Account's own rows. Expects the shared sample Job Listings to exist already.
async function seedPersonalRows(tx: Tx, userId: string, now: Date): Promise<void> {
  await tx.insert(profiles).values({ userId, ...sample.PROFILE, updatedAt: daysAgo(now, 7) });

  const [resume] = await tx
    .insert(resumes)
    .values({
      userId,
      ...sample.RESUME_FILE,
      extractedText: sample.RESUME_EXTRACTED_TEXT,
      redactedText: sample.RESUME_REDACTED_TEXT,
      isPrimary: true,
      profileUpdatedAt: daysAgo(now, 30),
      createdAt: daysAgo(now, 30),
    })
    .returning({ id: resumes.id });
  const resumeId = resume!.id;
  const fromResume = (quote: string | null) => ({ quote, resumeId: quote ? resumeId : null });

  await tx
    .insert(skills)
    .values(sample.SKILLS.map((s) => ({ userId, name: s.name, ...fromResume(s.quote) })));
  await tx
    .insert(experienceEntries)
    .values(sample.EXPERIENCE.map(({ quote, ...e }) => ({ userId, ...e, ...fromResume(quote) })));
  await tx
    .insert(educationEntries)
    .values(sample.EDUCATION.map(({ quote, ...e }) => ({ userId, ...e, ...fromResume(quote) })));
  await tx
    .insert(projects)
    .values(sample.PROJECTS.map(({ quote, ...p }) => ({ userId, ...p, ...fromResume(quote) })));

  await tx.insert(savedSearches).values(
    sample.SAVED_SEARCHES.map(({ lastViewedDaysAgo, ...s }) => ({
      userId,
      ...s,
      lastViewedAt: daysAgo(now, lastViewedDaysAgo),
      createdAt: daysAgo(now, 21),
    })),
  );

  const handAddedIds = {} as Record<sample.HandAddedKey, string>;
  for (const [key, l] of Object.entries(sample.HAND_ADDED_LISTINGS) as [
    sample.HandAddedKey,
    (typeof sample.HAND_ADDED_LISTINGS)[sample.HandAddedKey],
  ][]) {
    const { postedDaysAgo, ...rest } = l;
    const [row] = await tx
      .insert(jobListings)
      .values({ ...rest, kind: "hand_added", ownerUserId: userId, postedAt: daysAgo(now, postedDaysAgo) })
      .returning({ id: jobListings.id });
    handAddedIds[key] = row!.id;
  }

  for (const a of sample.APPLICATIONS) {
    const jobListingId =
      "sample" in a.listing ? SAMPLE_JOB_LISTINGS[a.listing.sample].id : handAddedIds[a.listing.handAdded];
    const first = a.stages[0]!;
    const last = a.stages.at(-1)!;
    const [app] = await tx
      .insert(applications)
      .values({
        userId,
        jobListingId,
        stage: last.stage,
        resumeSentId: a.resumeSent ? resumeId : null,
        createdAt: daysAgo(now, first.daysAgo),
        updatedAt: daysAgo(now, last.daysAgo),
      })
      .returning({ id: applications.id });
    await tx.insert(stageChanges).values(
      a.stages.map((s) => ({
        applicationId: app!.id,
        stage: s.stage,
        changedAt: daysAgo(now, s.daysAgo),
      })),
    );
    if (a.notes.length > 0) {
      await tx
        .insert(applicationNotes)
        .values(
          a.notes.map((n) => ({ applicationId: app!.id, body: n.body, notedAt: daysAgo(now, n.daysAgo) })),
        );
    }
  }

  await tx.insert(matches).values(
    Object.values(SAMPLE_JOB_LISTINGS).map((l: SampleListing) => ({
      userId,
      jobListingId: l.id,
      label: l.match.label,
      isLoose: l.match.isLoose,
      ...matchSortColumns(l.match.checklist),
      checklistVersion: l.match.checklist.version,
      checklist: l.match.checklist,
      scoredBeforeProfileChange: l.match.scoredBeforeProfileChange,
      // Scored shortly after each listing was posted.
      scoredAt: hoursAgo(now, Math.max(0, l.postedHoursAgo - 0.5)),
    })),
  );
}

// Reset demo: replaces the Demo Account's personal rows with a fresh copy of the sample
// data, dated from the account's creation as the first copy was. The account, its expiry,
// and its AI usage stay, so used live Matches don't refill.
export async function resetDemoAccount(db: Database, viewer: Viewer): Promise<void> {
  const userId = viewer.userId;
  await db.transaction(async (tx) => {
    // Applications first: they hold the hand-added Job Listings in place.
    await tx.delete(applications).where(eq(applications.userId, userId));
    await tx.delete(matches).where(eq(matches.userId, userId));
    await tx.delete(jobListings).where(eq(jobListings.ownerUserId, userId));
    for (const table of [savedSearches, skills, experienceEntries, educationEntries, projects, resumes]) {
      await tx.delete(table).where(eq(table.userId, userId));
    }
    await tx.delete(profiles).where(eq(profiles.userId, userId));
    await seedPersonalRows(tx, userId, viewer.createdAt);
  });
}

// Live Matches this Demo Account can still run. Reserved and settled calls count;
// released ones never ran.
export async function liveMatchesLeft(db: Database, userId: string): Promise<number> {
  const [used] = await db
    .select({ n: count() })
    .from(aiUsage)
    .where(
      and(eq(aiUsage.userId, userId), eq(aiUsage.purpose, "demo_live_match"), ne(aiUsage.status, "released")),
    );
  return Math.max(0, LIVE_MATCHES_PER_DEMO - used!.n);
}

// Removes a Demo Account whose seed copy failed, so no half-made account is left.
export async function deleteAccount(db: Database, userId: string): Promise<void> {
  await db.delete(users).where(eq(users.id, userId));
}

// Deletes every Demo Account that has expired. Its personal rows go with it (foreign keys
// cascade); shared sample Job Listings stay. Returns how many accounts were deleted.
export async function deleteExpiredDemoAccounts(db: Database, now: Date): Promise<number> {
  const deleted = await db
    .delete(users)
    .where(and(eq(users.kind, "demo"), lte(users.expiresAt, now)))
    .returning({ id: users.id });
  return deleted.length;
}

export type DemoCreationClaim = "allowed" | "address_limit" | "full";

// Checks both creation limits and, when they allow it, records the creation against the
// client address. `ipHash` is a keyed hash of the address, never the address itself.
// A transaction-scoped lock makes concurrent checks take turns. The account itself is
// written after the lock is released, so a burst of simultaneous requests can pass the
// active-account check a few at a time; the per-address count is exact.
export async function claimDemoCreation(db: Database, ipHash: string, now: Date): Promise<DemoCreationClaim> {
  const hourAgo = new Date(now.getTime() - HOUR_MS);
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('demo_creation'))`);
    const [active] = await tx
      .select({ n: count() })
      .from(users)
      .where(and(eq(users.kind, "demo"), gt(users.expiresAt, now)));
    if (active!.n >= DEMO_CREATION_LIMITS.active) return "full";
    const [fromAddress] = await tx
      .select({ n: count() })
      .from(demoIpCounts)
      .where(and(eq(demoIpCounts.ipHash, ipHash), gt(demoIpCounts.at, hourAgo)));
    if (fromAddress!.n >= DEMO_CREATION_LIMITS.perAddressPerHour) return "address_limit";
    await tx.insert(demoIpCounts).values({ ipHash, at: now });
    return "allowed";
  });
}

// Deletes demo IP counts older than 48 hours. Returns how many were deleted.
export async function deleteOldDemoIpCounts(db: Database, now: Date): Promise<number> {
  const cutoff = new Date(now.getTime() - DEMO_CREATION_LIMITS.keepAddressCountsMs);
  const deleted = await db
    .delete(demoIpCounts)
    .where(lt(demoIpCounts.at, cutoff))
    .returning({ id: demoIpCounts.id });
  return deleted.length;
}
