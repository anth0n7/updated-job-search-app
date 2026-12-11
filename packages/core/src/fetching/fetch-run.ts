import { providers, type Provider } from "@ardua/shared";
import { asc, eq } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/client.ts";
import { watchedCompanies } from "../db/schema.ts";
import type { Logger } from "../log.ts";
import { fetchCompany, type CompanyFetch } from "./fetch-company.ts";
import { deleteOldFetchRuns, finishFetchRun, recordCompanyFetch, startFetchRun } from "./fetch-records.ts";
import type { WatchedCompany } from "./save-board.ts";
import { createSourceClient, type HttpFetcher, type SourceClient } from "./source-client.ts";

export interface FetchRunDeps {
  db: Database;
  clock: Clock;
  fetcher: HttpFetcher;
  wait: (ms: number) => Promise<void>;
  logger: Logger;
  // The GitHub Actions run this is, linked from How it works.
  runUrl: string | null;
}

// Boards of one provider fetched at a time. Each board's requests go one after another.
const AT_ONCE = 2;
// What a provider's robots.txt asks for: one board at a time, this long apart.
const CRAWL_DELAY_MS: Partial<Record<Provider, number>> = { lever: 1000 };
const TOO_MANY_FAILED = 0.25;

// Fetches every active Watched Company. Each board succeeds or fails alone; the run itself fails
// only for the reasons in whyFailed, or by throwing when the database can't be reached.
export async function fetchAll(deps: FetchRunDeps): Promise<{ failure: string | null }> {
  const { db, clock, logger } = deps;
  const runId = await startFetchRun(db, deps.runUrl, clock.now());
  const companies = await db
    .select()
    .from(watchedCompanies)
    .where(eq(watchedCompanies.status, "active"))
    .orderBy(asc(watchedCompanies.provider), asc(watchedCompanies.board));

  const fetched: { provider: Provider; outcome: CompanyFetch["outcome"] }[] = [];
  const fetchOne = async (company: WatchedCompany, client: SourceClient) => {
    const result = await fetchCompany({ db, clock, client }, company).catch((err: unknown): CompanyFetch => {
      logger.error("board_not_saved", err, { provider: company.provider, board: company.board });
      return { outcome: "failed", error: "Couldn't be saved", found: 0, new: 0, changed: 0, closed: 0 };
    });
    await recordCompanyFetch(db, runId, company, result);
    fetched.push({ provider: company.provider, outcome: result.outcome });
    logger.info("board_done", { provider: company.provider, board: company.board, ...result });
  };

  await Promise.all(
    providers.map((provider) => {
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
  );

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
    if (boards.length > 0 && boards.every(isFailed)) return `Every ${provider} board failed`;
  }
  const failed = fetched.filter(isFailed).length;
  if (failed > fetched.length * TOO_MANY_FAILED) return `${failed} of ${fetched.length} boards failed`;
  return null;
}
