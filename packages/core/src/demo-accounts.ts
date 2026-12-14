import { and, count, eq, gt, isNull, lt, lte, notExists, notInArray, sql } from "drizzle-orm";
import type { Database, Tx } from "./db/client.ts";
import {
  applicationNotes,
  applications,
  demoIpCounts,
  certifications,
  educationEntries,
  experienceEntries,
  hiddenCompanies,
  hiddenJobListings,
  jobListings,
  matches,
  pastedDescriptions,
  profiles,
  projects,
  resumes,
  savedSearches,
  skills,
  stageChanges,
  users,
} from "./db/schema.ts";
import type { DemoSeed } from "./demo-seed/seeds.ts";
import * as sample from "./demo-seed/sample-user.ts";
import { freezeToSuitStage } from "./frozen-applications.ts";
import { saveMatch } from "./matches.ts";
import type { Viewer } from "./viewer.ts";
import { SAMPLE_DATES_ANCHOR } from "./viewer-job-listings.ts";

export const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;

export const DEMO_CREATION_LIMITS = {
  perAddressPerHour: 5,
  active: 200,
  // How long demo IP counts are kept.
  keepAddressCountsMs: 48 * 60 * 60 * 1000,
};

// The fictional junior developer every Demo Account starts as.
export const DEMO_USER_NAME = "Sam Rivera";

const HOUR_MS = 60 * 60 * 1000;
const hoursAgo = (now: Date, h: number) => new Date(now.getTime() - h * HOUR_MS);
const daysAgo = (now: Date, d: number) => hoursAgo(now, d * 24);

// Writes the shared sample Job Listings, dated relative to SAMPLE_DATES_ANCHOR. Fixed ids make this an
// update after the first time, which keeps the set in step with the seed file; the update never changes
// what another Demo Account sees, because the dates are fixed. Sample Job Listings no longer in the seed
// leave every feed: deleted, or closed while a Demo Account's Application still holds one.
async function upsertSampleJobListings(tx: Tx, seed: DemoSeed, now: Date) {
  for (const l of seed.listings) {
    const row = {
      kind: "sample" as const,
      ownerUserId: null,
      title: l.title,
      companyName: l.companyName,
      companyDomain: l.companyDomain,
      locationText: l.locationText,
      workMode: l.workMode,
      salaryText: l.salaryText,
      description: l.description,
      postedAt: hoursAgo(SAMPLE_DATES_ANCHOR, l.postedHoursAgo),
      closedAt: null,
    };
    await tx
      .insert(jobListings)
      .values({ id: l.id, ...row })
      .onConflictDoUpdate({ target: jobListings.id, set: row });
  }

  const retired = and(
    eq(jobListings.kind, "sample"),
    notInArray(
      jobListings.id,
      seed.listings.map((l) => l.id),
    ),
  );
  const held = tx
    .select({ id: applications.id })
    .from(applications)
    .where(eq(applications.jobListingId, jobListings.id));
  await tx.delete(jobListings).where(and(retired, notExists(held)));
  await tx
    .update(jobListings)
    .set({ closedAt: now })
    .where(and(retired, isNull(jobListings.closedAt)));
}

// Gives a new Demo Account its own copy of the sample User's personal rows:
// Profile, Primary Resume, Saved Searches, hand-added Job Listings, Applications,
// and the stored Matches from the seed. Every date is relative to `now`.
export async function copyDemoSeed(db: Database, userId: string, now: Date, seed: DemoSeed): Promise<void> {
  await db.transaction(async (tx) => {
    await upsertSampleJobListings(tx, seed, now);
    await seedPersonalRows(tx, userId, now, seed);
  });
}

// The Demo Account's own rows. Expects the shared sample Job Listings to exist already.
async function seedPersonalRows(tx: Tx, userId: string, now: Date, seed: DemoSeed): Promise<void> {
  const resumeId = await seedSampleProfile(tx, userId, now);
  await seedJobSearch(tx, userId, resumeId, now, seed);
}

// The sample User's Profile and Primary Resume, with what the Resume says. Returns the Resume's id.
export async function seedSampleProfile(tx: Tx, userId: string, now: Date): Promise<string> {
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
  return resumeId;
}

// The sample User's Saved Searches, hand-added Job Listings, Applications and Matches.
async function seedJobSearch(
  tx: Tx,
  userId: string,
  resumeId: string,
  now: Date,
  seed: DemoSeed,
): Promise<void> {
  await tx.insert(savedSearches).values(
    sample.SAVED_SEARCHES.map(({ lastViewedDaysAgo, ...s }) => ({
      userId,
      ...s,
      lastViewedAt: daysAgo(now, lastViewedDaysAgo),
      createdAt: daysAgo(now, 21),
    })),
  );

  const handAddedIds: Record<string, string> = {};
  for (const [key, l] of Object.entries(seed.handAdded)) {
    const { postedDaysAgo, match: _match, ...rest } = l;
    const [row] = await tx
      .insert(jobListings)
      .values({ ...rest, kind: "hand_added", ownerUserId: userId, postedAt: daysAgo(now, postedDaysAgo) })
      .returning({ id: jobListings.id });
    handAddedIds[key] = row!.id;
  }

  const applicationIds: string[] = [];
  for (const a of seed.applications) {
    const jobListingId = "shared" in a.listing ? a.listing.shared : handAddedIds[a.listing.handAdded]!;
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
    applicationIds.push(app!.id);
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

  // Each scored shortly after its Job Listing was posted.
  const scored = [
    ...seed.listings.map((l) => ({ id: l.id, match: l.match, postedHoursAgo: l.postedHoursAgo })),
    ...Object.entries(seed.handAdded).flatMap(([key, l]) =>
      l.match ? [{ id: handAddedIds[key]!, match: l.match, postedHoursAgo: l.postedDaysAgo * 24 }] : [],
    ),
  ];
  for (const { id, match, postedHoursAgo } of scored) {
    await saveMatch(tx, {
      userId,
      jobListingId: id,
      ...match,
      resumeId,
      scoredAt: hoursAgo(now, Math.max(0, postedHoursAgo - 0.5)),
    });
  }

  const viewer: Viewer = { userId, name: DEMO_USER_NAME, kind: "demo", expiresAt: null, createdAt: now };
  for (const id of applicationIds) await freezeToSuitStage(tx, viewer, id, now);
}

// The account column of every table Reset demo clears, in delete order: Applications first,
// since they hold the hand-added Job Listings in place. A new table pointing at users goes
// here or in the kept list of Reset demo's test (packages/api/src/demo-lifecycle.int.test.ts),
// which fails until it does.
export const DEMO_RESET_COLUMNS = [
  applications.userId,
  matches.userId,
  pastedDescriptions.userId,
  hiddenJobListings.userId,
  hiddenCompanies.userId,
  jobListings.ownerUserId,
  savedSearches.userId,
  skills.userId,
  experienceEntries.userId,
  educationEntries.userId,
  certifications.userId,
  projects.userId,
  resumes.userId,
  profiles.userId,
];

// Reset demo: replaces the Demo Account's personal rows with a fresh copy of the sample
// data, dated from the account's creation as the first copy was, and forgets its feed visits.
// The account, its expiry, and its AI usage stay, so used live Matches don't refill.
export async function resetDemoAccount(db: Database, viewer: Viewer, seed: DemoSeed): Promise<void> {
  const userId = viewer.userId;
  await db.transaction(async (tx) => {
    for (const column of DEMO_RESET_COLUMNS) {
      await tx.delete(column.table).where(eq(column, userId));
    }
    // The seed may have changed since the account was made.
    await upsertSampleJobListings(tx, seed, viewer.createdAt);
    await seedPersonalRows(tx, userId, viewer.createdAt, seed);
    // The New tab starts over as well, as on a first visit.
    await tx.update(users).set({ feedSeenAt: null, feedNewSince: null }).where(eq(users.id, userId));
  });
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
      .where(
        and(
          eq(demoIpCounts.ipHash, ipHash),
          eq(demoIpCounts.use, "demo_creation"),
          gt(demoIpCounts.at, hourAgo),
        ),
      );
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
