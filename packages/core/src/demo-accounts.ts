import { eq } from "drizzle-orm";
import type { Database } from "./db/client.ts";
import {
  applicationNotes,
  applications,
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

export const DEMO_LIFETIME_MS = 24 * 60 * 60 * 1000;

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
  });
}

// Removes a Demo Account whose seed copy failed, so no half-made account is left.
export async function deleteAccount(db: Database, userId: string): Promise<void> {
  await db.delete(users).where(eq(users.id, userId));
}
