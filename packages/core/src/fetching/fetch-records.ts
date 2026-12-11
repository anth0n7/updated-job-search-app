import { providers, type FetchStatusResponse, type HowItWorksResponse, type Provider } from "@ardua/shared";
import {
  and,
  count,
  countDistinct,
  desc,
  eq,
  exists,
  gte,
  inArray,
  isNotNull,
  isNull,
  lt,
  ne,
} from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { aiUsage, fetchRuns, fetchRunSources, jobListingSources, watchedCompanies } from "../db/schema.ts";
import type { CompanyFetch } from "./fetch-company.ts";

// The records each fetch run leaves, and what they tell people: when Job Listings were last fetched,
// and the numbers on How it works.

const DAY_MS = 24 * 60 * 60 * 1000;
const KEPT_MS = 30 * DAY_MS;
// A fetch older than this shows a warning: GitHub has probably switched the schedule off.
const OVERDUE_MS = DAY_MS;

export async function startFetchRun(db: Database, runUrl: string | null, now: Date): Promise<string> {
  const [run] = await db.insert(fetchRuns).values({ startedAt: now, runUrl }).returning({ id: fetchRuns.id });
  return run!.id;
}

export async function recordCompanyFetch(
  db: Database,
  fetchRunId: string,
  { provider, board }: { provider: Provider; board: string },
  fetched: CompanyFetch,
): Promise<void> {
  await db.insert(fetchRunSources).values({ fetchRunId, provider, board, ...fetched });
}

export async function finishFetchRun(
  db: Database,
  id: string,
  failure: string | null,
  now: Date,
): Promise<void> {
  await db.update(fetchRuns).set({ finishedAt: now, failure }).where(eq(fetchRuns.id, id));
}

export async function deleteOldFetchRuns(db: Database, now: Date): Promise<void> {
  await db.delete(fetchRuns).where(lt(fetchRuns.startedAt, new Date(now.getTime() - KEPT_MS)));
}

// The last run that got Job Listings from anywhere.
export async function lastFetch(db: Database) {
  const gotSomething = db
    .select({ id: fetchRunSources.id })
    .from(fetchRunSources)
    .where(and(eq(fetchRunSources.fetchRunId, fetchRuns.id), ne(fetchRunSources.outcome, "failed")));
  const [run] = await db
    .select({ id: fetchRuns.id, at: fetchRuns.finishedAt, runUrl: fetchRuns.runUrl })
    .from(fetchRuns)
    .where(and(isNotNull(fetchRuns.finishedAt), exists(gotSomething)))
    .orderBy(desc(fetchRuns.finishedAt))
    .limit(1);
  return run ? { ...run, at: run.at! } : null;
}

// Before the first fetch there's nothing to be overdue.
const isOverdue = (last: { at: Date } | null, now: Date) =>
  last !== null && now.getTime() - last.at.getTime() > OVERDUE_MS;

export async function fetchStatus(db: Database, now: Date): Promise<FetchStatusResponse> {
  const last = await lastFetch(db);
  return { lastFetchedAt: last?.at.toISOString() ?? null, overdue: isOverdue(last, now) };
}

export async function howItWorksStats(db: Database, now: Date): Promise<HowItWorksResponse> {
  const last = await lastFetch(db);
  const today = new Date(now.getTime() - DAY_MS);
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const isOpen = isNull(jobListingSources.closedAt);
  const isNew = and(isOpen, gte(jobListingSources.firstSeenAt, today));
  // A Job Listing found in several places counts once here, and once for each in `sources`.
  const total = { n: countDistinct(jobListingSources.jobListingId) };

  const [[active], [added], [scored], activeBy, addedBy, companiesBy, lastRecords, cutOff] =
    await Promise.all([
      db.select(total).from(jobListingSources).where(isOpen),
      db.select(total).from(jobListingSources).where(isNew),
      // From the AI ledger, whose rows outlive the accounts and Matches they were for.
      db
        .select({ n: count() })
        .from(aiUsage)
        .where(
          and(
            eq(aiUsage.status, "settled"),
            inArray(aiUsage.purpose, ["match", "demo_live_match"]),
            gte(aiUsage.at, monthStart),
          ),
        ),
      db
        .select({ provider: jobListingSources.provider, n: count() })
        .from(jobListingSources)
        .where(isOpen)
        .groupBy(jobListingSources.provider),
      db
        .select({ provider: jobListingSources.provider, n: count() })
        .from(jobListingSources)
        .where(isNew)
        .groupBy(jobListingSources.provider),
      db
        .select({ provider: watchedCompanies.provider, n: count() })
        .from(watchedCompanies)
        .where(eq(watchedCompanies.status, "active"))
        .groupBy(watchedCompanies.provider),
      last
        ? db
            .select({ provider: fetchRunSources.provider, n: count() })
            .from(fetchRunSources)
            .where(and(eq(fetchRunSources.fetchRunId, last.id), eq(fetchRunSources.outcome, "failed")))
            .groupBy(fetchRunSources.provider)
        : [],
      db
        .select({ companyName: watchedCompanies.companyName })
        .from(watchedCompanies)
        .where(and(eq(watchedCompanies.status, "active"), eq(watchedCompanies.cutOff, true)))
        .orderBy(watchedCompanies.companyName),
    ]);
  const of = (rows: { provider: string; n: number }[], provider: string) =>
    rows.find((row) => row.provider === provider)?.n ?? 0;

  return {
    lastFetch: last && { at: last.at.toISOString(), runUrl: last.runUrl },
    overdue: isOverdue(last, now),
    activeJobListings: active!.n,
    newToday: added!.n,
    matchesThisMonth: scored!.n,
    sources: providers
      .map((provider) => ({
        provider,
        companies: of(companiesBy, provider),
        active: of(activeBy, provider),
        newToday: of(addedBy, provider),
        failedBoards: of(lastRecords, provider),
      }))
      // Not until it's in use: it needs a key, and Saved Searches to ask.
      .filter((s) => s.provider !== "usajobs" || s.active > 0 || s.failedBoards > 0),
    cutOffCompanies: cutOff.map((company) => company.companyName),
  };
}
