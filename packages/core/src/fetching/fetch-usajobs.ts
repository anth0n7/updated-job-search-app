import type { Clock } from "../clock.ts";
import type { Database } from "../db/client.ts";
import type { Logger } from "../log.ts";
import type { CompanyFetch } from "./fetch-company.ts";
import { JobSourceError } from "./job-source.ts";
import type { BoardCounts } from "./save-board.ts";
import { saveUsaJobs } from "./save-usajobs.ts";
import type { SourceClient } from "./source-client.ts";
import { queriesWaiting, recordAsked } from "./usajobs-queries.ts";
import { searchUsaJobs, type UsaJobsAccess } from "./usajobs.ts";

const QUERIES_A_RUN = 20;

// Asks USAJobs this run's queries and saves what they find, as one combined result. Each query
// succeeds or fails alone. Null when no Saved Search asks for anything.
export async function fetchUsaJobs(
  { db, clock, client, logger }: { db: Database; clock: Clock; client: SourceClient; logger: Logger },
  access: UsaJobsAccess,
): Promise<CompanyFetch | null> {
  const queries = (await queriesWaiting(db)).slice(0, QUERIES_A_RUN);
  if (queries.length === 0) return null;

  const total: BoardCounts = { found: 0, new: 0, changed: 0, closed: 0 };
  // Queries overlap; each Job Listing is saved and counted once.
  const seen = new Set<string>();
  let worked = 0;
  let error: string | null = null;
  for (const query of queries) {
    try {
      const { jobs, newestOnly } = await searchUsaJobs(client, access, query);
      const unseen = jobs.filter((job) => !seen.has(job.listing.externalId));
      const counts = await saveUsaJobs(db, unseen, clock.now());
      for (const job of unseen) seen.add(job.listing.externalId);
      total.found += counts.found;
      total.new += counts.new;
      total.changed += counts.changed;
      await recordAsked(db, query, clock.now(), newestOnly);
      worked++;
    } catch (err) {
      if (!(err instanceof JobSourceError)) logger.error("usajobs_not_saved", err);
      error ??= err instanceof JobSourceError ? err.message : "Couldn't be saved";
      await recordAsked(db, query, clock.now());
      // Not answering, or refusing: the rest keep their place for the next run.
      if (err instanceof JobSourceError && err.reason !== "bad_format") break;
    }
  }
  if (error && worked > 0) error = `${worked} of ${queries.length} queries worked: ${error}`;
  return { ...total, outcome: worked > 0 ? "fetched" : "failed", error };
}
