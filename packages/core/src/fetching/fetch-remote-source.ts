import { needsCredit, remoteProviders, type JobDetails, type RemoteProvider } from "@ardua/shared";
import { and, inArray, isNull, lt, or } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/client.ts";
import { remoteSources } from "../db/schema.ts";
import type { Logger } from "../log.ts";
import type { Viewer } from "../viewer.ts";
import { JOB_SOURCES, type CompanyFetch } from "./fetch-company.ts";
import { JobSourceError, type SourceListing } from "./job-source.ts";
import { saveRemoteSource } from "./save-remote-source.ts";
import { createSourceClient, type HttpFetcher, type SourceClient } from "./source-client.ts";

const DAY_MS = 24 * 60 * 60 * 1000;
// A Job Listing not checked for this long is checked again when someone opens it.
const STALE_MS = 7 * DAY_MS;
// But not again this soon: Remotive asks for at most four requests a day.
const RECHECK_EVERY_MS = 6 * 60 * 60 * 1000;
// How long opening one waits for that.
const RECHECK_TIMEOUT_MS = 5_000;

// Remotive and RemoteOK are fetched once they're in the database, as Watched Companies are.
export async function addRemoteSources(db: Database): Promise<void> {
  await db
    .insert(remoteSources)
    .values(remoteProviders.map((provider) => ({ provider })))
    .onConflictDoNothing();
}

export async function activeRemoteSources(db: Database): Promise<RemoteProvider[]> {
  const rows = await db.select({ provider: remoteSources.provider }).from(remoteSources);
  return rows.map((row) => row.provider);
}

// Fetches Remotive or RemoteOK and saves it. One that can't be had is an outcome; only a failure to
// save throws.
export async function fetchRemoteSource(
  { db, clock, client }: { db: Database; clock: Clock; client: SourceClient },
  provider: RemoteProvider,
): Promise<CompanyFetch> {
  let listings: SourceListing[] | null = null;
  let error: string | null = null;
  try {
    const fetched = await JOB_SOURCES[provider].fetchBoard(client, provider, null);
    if (fetched === "not_modified") throw new JobSourceError("bad_format", "Not modified, without asking");
    listings = fetched.listings;
  } catch (err) {
    if (!(err instanceof JobSourceError)) throw err;
    error = err.message;
  }
  const counts = await saveRemoteSource(db, provider, listings, clock.now());
  return { ...counts, outcome: error === null ? "fetched" : "failed", error };
}

// Checks a Job Listing a User is opening, when the Remotive or RemoteOK fetch it came from hasn't
// worked for a week. Fetching again is the only way to: neither gives one Job Listing alone. So this
// saves what every account sees, though one account's request set it off; nothing of that account's
// goes into it. A Demo Account's request never does. Returns whether it fetched anything.
export async function recheckWhenOpened(
  { db, clock, fetcher, logger }: { db: Database; clock: Clock; fetcher: HttpFetcher; logger: Logger },
  viewer: Viewer,
  { sources }: Pick<JobDetails, "sources">,
): Promise<boolean> {
  const from = sources.map((s) => s.provider).filter(needsCredit);
  if (viewer.kind === "demo" || from.length === 0) return false;
  const ago = (ms: number) => new Date(clock.now().getTime() - ms);
  try {
    // Claimed, so people opening several at once fetch it once.
    const claimed = await db
      .update(remoteSources)
      .set({ recheckedAt: clock.now() })
      .where(
        and(
          inArray(remoteSources.provider, from),
          lt(remoteSources.lastFetchedAt, ago(STALE_MS)),
          or(isNull(remoteSources.recheckedAt), lt(remoteSources.recheckedAt, ago(RECHECK_EVERY_MS))),
        ),
      )
      .returning({ provider: remoteSources.provider });
    const client = createSourceClient({
      fetcher: (url, init) => fetcher(url, { ...init, signal: AbortSignal.timeout(RECHECK_TIMEOUT_MS) }),
      clock,
      // Someone is waiting, so it isn't tried again.
      wait: () => Promise.reject(new JobSourceError("unreachable", "No answer")),
    });
    const results = await Promise.all(
      claimed.map(async ({ provider }) => {
        const result = await fetchRemoteSource({ db, clock, client }, provider);
        logger.info("job_source_rechecked", { provider, ...result });
        return result.outcome === "fetched";
      }),
    );
    return results.includes(true);
  } catch (err) {
    // They still see it as it was.
    logger.error("job_source_not_rechecked", err);
    return false;
  }
}
