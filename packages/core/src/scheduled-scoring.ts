import {
  hasFullDescription,
  MIN_FULL_DESCRIPTION_LENGTH,
  searchCriteria,
  type SearchCriteria,
} from "@ardua/shared";
import { and, asc, desc, eq, gt, gte, isNotNull, isNull, lt, lte, notExists, or, sql } from "drizzle-orm";
import type { AiGateway } from "./ai-gateway.ts";
import type { Clock } from "./clock.ts";
import type { Database, Tx } from "./db/client.ts";
import {
  aiUsage,
  applications,
  matchBatches,
  matchBatchItems,
  matches,
  savedSearches,
  users,
} from "./db/schema.ts";
import { getJobToScore } from "./job-listings.ts";
import type { Logger } from "./log.ts";
import {
  aiChecklist,
  finishMatch,
  matchQuestion,
  personToScore,
  scoreJobListing,
  type MatchQuestion,
  type PersonToScore,
} from "./match-scorer.ts";
import { outsideProfile } from "./profile-filter.ts";
import { getPreferences } from "./profiles.ts";
import { fitsSearch, SearchTooBroadError, titleIsCloseTo, withSearchTimeout } from "./search.ts";
import type { Viewer } from "./viewer.ts";
import { viewerJobListings } from "./viewer-job-listings.ts";

// Scoring Job Listings before their User opens them: in batches, at half the price, sent after each
// fetch and collected by the hourly job; or a few right away, when the User is likely waiting. Never
// for Demo Accounts.

export interface ScheduledScoringDeps {
  db: Database;
  clock: Clock;
  ai: AiGateway;
  logger: Logger;
}

const HOUR_MS = 60 * 60 * 1000;
const WEEK_MS = 7 * 24 * HOUR_MS;

// The most of one User's Job Listings in batches at once. What each could cost is set aside until it's
// collected, so this leaves the User enough to score one by opening it.
const MOST_IN_BATCHES = 100;
const RIGHT_AWAY = 20;
// Asked at a time, of those.
const AT_ONCE = 4;
// A batch that takes longer has its newest scored right away.
const SLOW_BATCH_MS = 6 * HOUR_MS;
// Anthropic's batches are over in 24 hours. One that still can't be had by then is given up on.
const LOST_BATCH_MS = 48 * HOUR_MS;
// One that wasn't sent by now belonged to a run that crashed.
const SENDING_MS = HOUR_MS;

// The scoring queue ----------------------------------------------------------------

type Queued = { id: string; isUnscored: boolean; needsRescoring: boolean };

// A User's Job Listings to score ahead of time, newest first. Those the Profile filters let through
// whose title is close to a target title, or that fit a Saved Search, if they have no Match yet or an
// out of date one. A Saved Search that takes too long to look through is left out: the rest are looked
// through each on its own. Throws when even the target titles alone take too long.
async function scoringQueue(
  db: Database,
  viewer: Viewer,
  now: Date,
  // Leaves out the ones already in a batch, or posted before a time.
  options: { skipSent?: boolean; postedSince?: Date } = {},
): Promise<Queued[]> {
  const prefs = await getPreferences(db, viewer);
  if (!prefs || viewer.kind === "demo") return [];
  const searches = (await db.select().from(savedSearches).where(eq(savedSearches.userId, viewer.userId))).map(
    (s) => searchCriteria.parse(s),
  );
  const queued = (titles: string[], criteria: SearchCriteria[]) =>
    withSearchTimeout(db, (tx) => queuedFor(tx, viewer, now, titles, criteria, options)).catch((err) => {
      if (err instanceof SearchTooBroadError) return null;
      throw err;
    });

  let rows = await queued(prefs.targetTitles, searches);
  if (!rows) {
    const byTitle = await queued(prefs.targetTitles, []);
    // Then it isn't a Saved Search that's slow, but the database: trying each would only wait longer.
    if (!byTitle) throw new Error("Choosing what to score took too long");
    const each = [byTitle, ...(await inTurn(searches, (s) => queued([], [s])))];
    const byId = new Map(each.flatMap((found) => found ?? []).map((row) => [row.id, row]));
    rows = [...byId.values()].sort(
      (a, b) => b.postedAt.getTime() - a.postedAt.getTime() || (a.id < b.id ? -1 : 1),
    );
  }
  return rows
    .filter((listing) => outsideProfile(listing, prefs) === null)
    .map(({ id, isUnscored, needsRescoring }) => ({ id, isUnscored, needsRescoring }));
}

// One at a time, so that the slow ones don't keep the database busy together.
async function inTurn<T, R>(all: T[], work: (one: T) => Promise<R>): Promise<R[]> {
  const done: R[] = [];
  for (const one of all) done.push(await work(one));
  return done;
}

// Those whose title is close to one of the titles, or that fit one of the criteria.
async function queuedFor(
  db: Tx,
  viewer: Viewer,
  now: Date,
  titles: string[],
  criteria: SearchCriteria[],
  { skipSent = false, postedSince }: { skipSent?: boolean; postedSince?: Date },
) {
  // Open ones the viewer hasn't hidden. One that closed is scored if it's opened.
  const listings = viewerJobListings(db, viewer);

  const weekAgo = new Date(now.getTime() - WEEK_MS);
  // A Job Listing whose wording changes often is scored again once a week.
  const reworded = and(gt(listings.wordingChangedAt, matches.scoredAt), lte(matches.scoredAt, weekAgo));
  const sent = db
    .select({ one: sql`1` })
    .from(matchBatchItems)
    .where(
      and(
        eq(matchBatchItems.userId, viewer.userId),
        eq(matchBatchItems.jobListingId, listings.id),
        or(
          skipSent ? eq(matchBatchItems.status, "pending") : undefined,
          // One the AI couldn't answer would likely fail again.
          and(eq(matchBatchItems.status, "failed"), gt(matchBatchItems.at, weekAgo)),
        ),
      ),
    );
  // An Application past Saved keeps the Match it has.
  const frozen = db
    .select({ one: sql`1` })
    .from(applications)
    .where(
      and(
        eq(applications.userId, viewer.userId),
        eq(applications.jobListingId, listings.id),
        isNotNull(applications.frozenMatch),
      ),
    );
  return db
    .select({
      id: listings.id,
      postedAt: listings.postedAt,
      title: listings.title,
      locationText: listings.locationText,
      workMode: listings.workMode,
      isUnscored: sql<boolean>`${matches.id} is null`,
      needsRescoring: sql<boolean>`coalesce(${matches.needsRescoring}, false)`,
    })
    .from(listings)
    .leftJoin(matches, and(eq(matches.jobListingId, listings.id), eq(matches.userId, viewer.userId)))
    .where(
      and(
        eq(listings.kind, "fetched"),
        postedSince && gte(listings.postedAt, postedSince),
        or(isNull(matches.id), eq(matches.needsRescoring, true), reworded),
        // Roughly; hasFullDescription decides when it's asked about.
        sql`length(${listings.description}) >= ${MIN_FULL_DESCRIPTION_LENGTH}`,
        notExists(sent),
        notExists(frozen),
        or(
          ...titles.map((title) => titleIsCloseTo(listings, title)),
          ...criteria.map((c) => fitsSearch(listings, viewer, c, now)),
        ) ?? sql`false`,
      ),
    )
    .orderBy(desc(listings.postedAt), asc(listings.id));
}

// How recently a Job Listing was posted for jobListingsWaiting to count it.
const WAITING_WITHIN_MS = 3 * 24 * 60 * 60 * 1000;

// How many of the viewer's Job Listings posted in the last 3 days are waiting to be scored. Only
// those: this is counted whenever the Jobs feed is opened, and looking through every one takes seconds.
export async function jobListingsWaiting(db: Database, viewer: Viewer, now: Date): Promise<number> {
  const queue = await scoringQueue(db, viewer, now, {
    postedSince: new Date(now.getTime() - WAITING_WITHIN_MS),
  });
  return queue.filter((listing) => listing.isUnscored).length;
}

async function realUsers(db: Database): Promise<Viewer[]> {
  const rows = await db
    .select()
    .from(users)
    .where(and(eq(users.kind, "real"), eq(users.disabled, false)))
    .orderBy(asc(users.createdAt), asc(users.id));
  return rows.map(asViewer);
}

const asViewer = (user: typeof users.$inferSelect): Viewer => ({
  userId: user.id,
  name: user.name,
  kind: user.kind,
  expiresAt: user.expiresAt,
  createdAt: user.createdAt,
});

// Right away -----------------------------------------------------------------------

// Scores the newest few in a User's queue now, without waiting for a batch.
// Checks the limits first: choosing what to score is the costly part.
export async function scoreNewestRightAway(deps: ScheduledScoringDeps, viewer: Viewer): Promise<void> {
  if (viewer.kind === "demo") return;
  const left = await deps.ai.rightAwayLeftToday(viewer.userId);
  if (left === 0 || (await deps.ai.standing(viewer)) !== "ok") return;
  // One already in a batch may have been asked about the User as they were.
  const queue = await scoringQueue(deps.db, viewer, deps.clock.now());
  // The scorer leaves a reworded one alone; it waits for a batch.
  const scorable = queue.filter((listing) => listing.isUnscored || listing.needsRescoring);
  await scoreRightAway(
    deps,
    viewer,
    scorable.slice(0, Math.min(RIGHT_AWAY, left)).map((listing) => listing.id),
  );
}

async function scoreRightAway({ logger, ...deps }: ScheduledScoringDeps, viewer: Viewer, ids: string[]) {
  const queue = [...ids];
  let asked = 0;
  let scored = 0;
  const work = async () => {
    for (let id = queue.shift(); id; id = queue.shift()) {
      const result = await scoreJobListing(deps, viewer, id, "", { isRightAway: true });
      const refusal = result.ok ? result.refusal : null;
      // So would the rest be.
      if (refusal === "capped" || refusal === "paused") queue.length = 0;
      // Already being scored, or scored meanwhile: the AI wasn't asked.
      else if (refusal !== "in_progress") asked++;
      if (!refusal) scored++;
    }
  };
  await Promise.all(Array.from({ length: AT_ONCE }, work));
  logger.info("scored_right_away", { asked, scored });
}

// Sending batches ------------------------------------------------------------------

// Sends each User's newest unscored and out of date Job Listings to be scored, as far as their AI
// limit goes.
export async function sendMatchBatches(deps: ScheduledScoringDeps): Promise<void> {
  await forEachUser(deps, await realUsers(deps.db), (viewer) => sendBatchFor(deps, viewer));
}

// One User's trouble doesn't stop the rest.
async function forEachUser<T>({ logger }: ScheduledScoringDeps, all: T[], work: (one: T) => Promise<void>) {
  for (const one of all) {
    await work(one).catch((err: unknown) => logger.error("scheduled_scoring_failed", err));
  }
}

async function sendBatchFor({ db, clock, ai, logger }: ScheduledScoringDeps, viewer: Viewer): Promise<void> {
  if ((await ai.standing(viewer)) !== "ok") return;
  const now = clock.now();
  const pending = and(eq(matchBatchItems.userId, viewer.userId), eq(matchBatchItems.status, "pending"));
  const room = MOST_IN_BATCHES - (await db.$count(matchBatchItems, pending));
  const queue = room > 0 ? await scoringQueue(db, viewer, now, { skipSent: true }) : [];
  const person = queue.length > 0 ? await personToScore(db, viewer, now) : null;
  if (!person) return;

  const [batch] = await db.insert(matchBatches).values({ userId: viewer.userId, sentAt: now }).returning();
  const batchId = batch!.id;
  const isBatch = eq(matchBatches.id, batchId);
  const questions: {
    id: string;
    usageId: string;
    question: MatchQuestion["question"] & { purpose: "match" };
  }[] = [];
  const reservedIds: string[] = [];
  try {
    for (const { id: jobListingId } of queue.slice(0, room)) {
      const found = await getJobToScore(db, viewer, jobListingId);
      if (!found || !hasFullDescription(found.job.description)) continue;
      const { question: asked, hash: questionHash } = matchQuestion(person, found.job, now);
      const question = { ...asked, purpose: "match" as const };
      const reserved = await ai.reserveForBatch(question);
      if (!reserved.ok) break;
      const { usageId } = reserved;
      reservedIds.push(usageId);
      const [item] = await db
        .insert(matchBatchItems)
        .values({ batchId, userId: viewer.userId, jobListingId, usageId, questionHash, at: now })
        .onConflictDoNothing()
        .returning();
      // Another run has just sent it.
      if (!item) await ai.giveUp([usageId], { mayHaveRun: false });
      else questions.push({ id: item.id, usageId, question });
    }
  } catch (err) {
    // Nothing was sent, so nothing was spent.
    await ai.giveUp(reservedIds, { mayHaveRun: false });
    await db.delete(matchBatches).where(isBatch);
    throw err;
  }

  const sent = questions.length > 0 ? await ai.sendBatch(questions) : null;
  if (!sent?.ok) {
    await db.delete(matchBatches).where(isBatch);
    return;
  }
  await db.update(matchBatches).set({ anthropicId: sent.anthropicId }).where(isBatch);
  logger.info("match_batch_sent", { jobListings: questions.length });
}

// Collecting batches ---------------------------------------------------------------

type Batch = typeof matchBatches.$inferSelect;

// Saves the Matches from every batch that's ready. One that's taking too long has its newest scored
// right away instead.
export async function collectMatchBatches(deps: ScheduledScoringDeps): Promise<void> {
  const { db } = deps;
  const waiting = await db
    .select({ batch: matchBatches, user: users })
    .from(matchBatches)
    .innerJoin(users, eq(users.id, matchBatches.userId))
    .where(isNull(matchBatches.collectedAt))
    .orderBy(asc(matchBatches.sentAt));
  await forEachUser(deps, waiting, ({ batch, user }) => collectBatch(deps, batch, asViewer(user)));
}

async function collectBatch(deps: ScheduledScoringDeps, batch: Batch, viewer: Viewer): Promise<void> {
  const { db, clock, ai, logger } = deps;
  const age = clock.now().getTime() - batch.sentAt.getTime();
  const { anthropicId } = batch;
  if (!anthropicId) {
    // Unless it reached Anthropic just before the crash, it cost nothing.
    if (age >= SENDING_MS) await giveUpOn(deps, batch, { mayHaveRun: await reachedAnthropic(deps, batch) });
    return;
  }
  try {
    if (await ai.batchEnded(anthropicId)) {
      await saveAnswers(deps, batch, anthropicId, viewer);
      return;
    }
  } catch (err) {
    if (age >= LOST_BATCH_MS) await giveUpOn(deps, batch, { mayHaveRun: true });
    logger.error("match_batch_not_collected", err);
    return;
  }
  if (age < SLOW_BATCH_MS || batch.fellBackAt) return;
  // Before, so that a failure doesn't score them every hour.
  await db.update(matchBatches).set({ fellBackAt: clock.now() }).where(eq(matchBatches.id, batch.id));
  const listings = viewerJobListings(db, viewer);
  const newest = await db
    .select({ id: listings.id })
    .from(matchBatchItems)
    .innerJoin(listings, eq(listings.id, matchBatchItems.jobListingId))
    .where(and(eq(matchBatchItems.batchId, batch.id), eq(matchBatchItems.status, "pending")))
    .orderBy(desc(listings.postedAt), asc(listings.id))
    .limit(RIGHT_AWAY);
  await scoreRightAway(
    deps,
    viewer,
    newest.map((listing) => listing.id),
  );
}

// Batches collected over KEEP_BATCHES_MS ago, with their items: what they found is in the Matches.
// One still waiting is never deleted, so what's set aside for it stays set aside.
const KEEP_BATCHES_MS = 30 * 24 * HOUR_MS;

export async function deleteOldMatchBatches(db: Database, now: Date): Promise<number> {
  const deleted = await db
    .delete(matchBatches)
    .where(lt(matchBatches.collectedAt, new Date(now.getTime() - KEEP_BATCHES_MS)))
    .returning({ id: matchBatches.id });
  return deleted.length;
}

const pendingIn = (batch: Batch) =>
  and(eq(matchBatchItems.batchId, batch.id), eq(matchBatchItems.status, "pending"));

// Whether Anthropic took a batch whose id wasn't saved.
async function reachedAnthropic({ db }: ScheduledScoringDeps, batch: Batch): Promise<boolean> {
  const [sent] = await db
    .select({ id: aiUsage.id })
    .from(matchBatchItems)
    .innerJoin(aiUsage, eq(aiUsage.id, matchBatchItems.usageId))
    .where(and(eq(matchBatchItems.batchId, batch.id), isNotNull(aiUsage.anthropicId)))
    .limit(1);
  return !!sent;
}

// A batch nobody can say became of. Its Job Listings go back in the queue.
async function giveUpOn(
  { db, clock, ai }: ScheduledScoringDeps,
  batch: Batch,
  { mayHaveRun }: { mayHaveRun: boolean },
): Promise<void> {
  const left = await db.select().from(matchBatchItems).where(pendingIn(batch));
  await ai.giveUp(
    left.map((item) => item.usageId),
    { mayHaveRun },
  );
  await db.update(matchBatchItems).set({ status: "asked_again" }).where(pendingIn(batch));
  await db.update(matchBatches).set({ collectedAt: clock.now() }).where(eq(matchBatches.id, batch.id));
}

async function saveAnswers(
  deps: ScheduledScoringDeps,
  batch: Batch,
  anthropicId: string,
  viewer: Viewer,
): Promise<void> {
  const { db, clock, ai, logger } = deps;
  const items = await db.select().from(matchBatchItems).where(pendingIn(batch));
  const byId = new Map(items.map((item) => [item.id, item]));
  const usageIds = new Map(items.map((item) => [item.id, item.usageId]));
  const counts = { scored: 0, failed: 0, asked_again: 0 };
  for await (const { id, result } of ai.batchAnswers(anthropicId, usageIds, aiChecklist)) {
    let status: keyof typeof counts;
    if (result.ok) {
      const person = await personToScore(db, viewer, clock.now());
      status = person ? await saveAnswer(deps, batch, person, byId.get(id)!, result) : "asked_again";
    } else status = result.reason === "expired" ? "asked_again" : "failed";
    await db.update(matchBatchItems).set({ status }).where(eq(matchBatchItems.id, id));
    byId.delete(id);
    counts[status]++;
  }
  // Any that Anthropic said nothing of.
  const missing = [...byId.values()];
  await ai.giveUp(
    missing.map((item) => item.usageId),
    { mayHaveRun: false },
  );
  await db.update(matchBatchItems).set({ status: "asked_again" }).where(pendingIn(batch));
  await db.update(matchBatches).set({ collectedAt: clock.now() }).where(eq(matchBatches.id, batch.id));
  logger.info("match_batch_collected", { ...counts, missing: missing.length });
}

// Saves one Match, unless a newer one was made meanwhile. An answer about the Job Listing, the Resume
// or the Profile as they used to be is dropped.
async function saveAnswer(
  deps: ScheduledScoringDeps,
  batch: Batch,
  person: PersonToScore,
  item: typeof matchBatchItems.$inferSelect,
  answer: Parameters<typeof finishMatch>[4],
): Promise<"scored" | "asked_again"> {
  const { db } = deps;
  const { viewer } = person;
  const found = await getJobToScore(db, viewer, item.jobListingId);
  if (!found) return "asked_again";
  const asked = matchQuestion(person, found.job, batch.sentAt);
  if (asked.hash !== item.questionHash) return "asked_again";
  const [newer] = await db
    .select({ id: matches.id })
    .from(matches)
    .where(
      and(
        eq(matches.userId, viewer.userId),
        eq(matches.jobListingId, item.jobListingId),
        gt(matches.scoredAt, batch.sentAt),
      ),
    );
  if (!newer) await finishMatch(deps, person, found.job, asked, answer);
  return "scored";
}
