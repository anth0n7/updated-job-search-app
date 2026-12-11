import {
  createAiGateway,
  createLogger,
  fetchAll,
  sendMatchBatches,
  type AnthropicClients,
  type FetchRunDeps,
  type Logger,
} from "@ardua/core";

export type FetchJobDeps = Omit<FetchRunDeps, "logger" | "runUrl"> & {
  logger?: Logger;
  runUrl?: string | null;
  // Anthropic, for scoring Matches. Null (no key) scores none.
  anthropic?: AnthropicClients | null;
};

// The fetch run (GitHub Actions, .github/workflows/fetch.yml): fetches Job Listings, then sends them
// to be scored. `failure` says why the whole fetch failed, if it did.
export async function runFetchJob({
  logger = createLogger(),
  runUrl = null,
  anthropic = null,
  ...deps
}: FetchJobDeps): Promise<{ failure: string | null }> {
  const { db, clock } = deps;
  const { failure } = await fetchAll({ ...deps, logger, runUrl });
  if (failure) logger.warn("fetch_run_failed", { failure });
  else logger.info("fetch_run_done");
  const ai = createAiGateway({ db, clock, clients: anthropic, logger });
  await sendMatchBatches({ db, clock, ai, logger });
  return { failure };
}
