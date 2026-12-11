import { boardProviders, providerNames, providers, type BoardProvider, type Provider } from "@ardua/shared";
import { asc, eq } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/client.ts";
import { watchedCompanies } from "../db/schema.ts";
import type { Logger } from "../log.ts";
import { fetchCompany, type CompanyFetch } from "./fetch-company.ts";
import { activeRemoteSources, fetchRemoteSource } from "./fetch-remote-source.ts";
import { fetchUsaJobs } from "./fetch-usajobs.ts";
import { deleteOldFetchRuns, finishFetchRun, recordCompanyFetch, startFetchRun } from "./fetch-records.ts";
import type { WatchedCompany } from "./save-board.ts";
import { closePastClosingDate, USAJOBS_BOARD } from "./save-usajobs.ts";
import { createSourceClient, type HttpFetcher, type SourceClient } from "./source-client.ts";
import type { UsaJobsAccess } from "./usajobs.ts";

export interface FetchRunDeps {
  db: Database;
  clock: Clock;
  fetcher: HttpFetcher;
  wait: (ms: number) => Promise<void>;
  logger: Logger;
  // The GitHub Actions run this is, linked from How it works.
  runUrl: string | null;
  // Without it, USAJobs is left out.
  usaJobs?: UsaJobsAccess | null;
}

// Boards of one provider fetched at a time. Each board's requests go one after another.
const AT_ONCE = 2;
// What a provider's robots.txt asks for: one board at a time, this long apart.
const CRAWL_DELAY_MS: Partial<Record<BoardProvider, number>> = { lever: 1000 };
const TOO_MANY_FAILED = 0.25;
const NOT_SAVED: CompanyFetch = {
  outcome: "failed",
  error: "Couldn't be saved",
  found: 0,
  new: 0,
  changed: 0,
  closed: 0,
};

// Fetches every active Watched Company, Remotive, RemoteOK and USAJobs. Each board succeeds or fails alone;
// the run itself fails only for the reasons in whyFailed, or by throwing when the database can't be
// reached.
export async function fetchAll(deps: FetchRunDeps): Promise<{ failure: string | null }> {
  const { db, clock, logger } = deps;
  const runId = await startFetchRun(db, deps.runUrl, clock.now());
  const companies = await db
    .select()
    .from(watchedCompanies)
    .where(eq(watchedCompanies.status, "active"))
    .orderBy(asc(watchedCompanies.provider), asc(watchedCompanies.board));

  const fetched: { provider: Provider; outcome: CompanyFetch["outcome"] }[] = [];
  const record = async (
    { provider, board }: { provider: Provider; board: string },
    fetching: Promise<CompanyFetch>,
  ) => {
    const result = await fetching.catch((err: unknown): CompanyFetch => {
      logger.error("board_not_saved", err, { provider, board });
      return NOT_SAVED;
    });
    await recordCompanyFetch(db, runId, { provider, board }, result);
    fetched.push({ provider, outcome: result.outcome });
    logger.info("board_done", { provider, board, ...result });
  };
  const fetchOne = (company: WatchedCompany, client: SourceClient) =>
    record(company, fetchCompany({ db, clock, client }, company));
  const remote = await activeRemoteSources(db);

  // One combined record, however many queries.
  const fetchFromUsaJobs = async () => {
    const client = createSourceClient(deps);
    let result: CompanyFetch | null = null;
    let closed = 0;
    try {
      if (deps.usaJobs) result = await fetchUsaJobs({ db, clock, client, logger }, deps.usaJobs);
      else logger.info("usajobs_not_configured");
      // Even without a key, or when USAJobs fails.
      closed = await closePastClosingDate(db, clock.now());
    } catch (err) {
      logger.error("usajobs_not_saved", err);
      result = NOT_SAVED;
    }
    if (!result) return;
    await recordCompanyFetch(db, runId, USAJOBS_BOARD, { ...result, closed });
    fetched.push({ provider: "usajobs", outcome: result.outcome });
    logger.info("board_done", { ...USAJOBS_BOARD, ...result, closed });
  };

  await Promise.all([
    fetchFromUsaJobs(),
    ...remote.map((provider) =>
      record(
        { provider, board: provider },
        fetchRemoteSource({ db, clock, client: createSourceClient(deps) }, provider),
      ),
    ),
    ...boardProviders.map((provider) => {
      const queue = companies.filter((c) => c.provider === provider);
      const client = createSourceClient(deps);
      const delay = CRAWL_DELAY_MS[provider];
      const work = async () => {
        for (let next = queue.shift(); next; next = queue.shift()) {
          await fetchOne(next, client);
          if (delay && queue.length > 0) await deps.wait(delay);
        }
      };
      return Promise.all(Array.from({ length: delay ? 1 : AT_ONCE }, work));
    }),
  ]);

  const failure = whyFailed(fetched);
  await finishFetchRun(db, runId, failure, clock.now());
  await deleteOldFetchRuns(db, clock.now());
  return { failure };
}

// A whole provider failing, or over a quarter of all boards.
function whyFailed(fetched: { provider: Provider; outcome: CompanyFetch["outcome"] }[]): string | null {
  const isFailed = (f: { outcome: string }) => f.outcome === "failed";
  for (const provider of providers) {
    const boards = fetched.filter((f) => f.provider === provider);
    if (boards.length > 0 && boards.every(isFailed)) {
      return provider === "usajobs" ? `${providerNames[provider]} failed` : `Every ${provider} board failed`;
    }
  }
  const failed = fetched.filter(isFailed).length;
  if (failed > fetched.length * TOO_MANY_FAILED) return `${failed} of ${fetched.length} boards failed`;
  return null;
}
