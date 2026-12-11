import { createLogger, fetchAll, type FetchRunDeps, type Logger } from "@ardua/core";

export type FetchJobDeps = Omit<FetchRunDeps, "logger" | "runUrl"> & {
  logger?: Logger;
  runUrl?: string | null;
};

// The fetch run (GitHub Actions, .github/workflows/fetch.yml). `failure` says why the whole run
// failed, if it did. Later tickets add sending Match batches.
export async function runFetchJob({
  logger = createLogger(),
  runUrl = null,
  ...deps
}: FetchJobDeps): Promise<{ failure: string | null }> {
  const { failure } = await fetchAll({ ...deps, logger, runUrl });
  if (failure) logger.warn("fetch_run_failed", { failure });
  else logger.info("fetch_run_done");
  return { failure };
}
