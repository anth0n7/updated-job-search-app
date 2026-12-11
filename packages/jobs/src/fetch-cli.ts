// Runs the fetch run once against DATABASE_URL. Exits non-zero when the run fails, so the GitHub
// Actions run shows red and GitHub emails the owner.
import { setTimeout as wait } from "node:timers/promises";
import {
  addRemoteSources,
  addSeedCompanies,
  anthropicFromEnv,
  connectDatabase,
  createLogger,
  logUncaughtErrors,
  loadLocalEnv,
  requireEnv,
  systemClock,
  usaJobsFromEnv,
} from "@ardua/core";
import { runFetchJob } from "./fetch-run.ts";

const logger = createLogger();
logUncaughtErrors(logger);
loadLocalEnv();
const { GITHUB_SERVER_URL, GITHUB_REPOSITORY, GITHUB_RUN_ID } = process.env;
const runUrl = GITHUB_RUN_ID
  ? `${GITHUB_SERVER_URL}/${GITHUB_REPOSITORY}/actions/runs/${GITHUB_RUN_ID}`
  : null;
const { db, close } = connectDatabase(requireEnv("DATABASE_URL"));
try {
  await addSeedCompanies(db);
  await addRemoteSources(db);
  const { failure } = await runFetchJob({
    db,
    clock: systemClock,
    fetcher: fetch,
    wait: (ms) => wait(ms),
    logger,
    runUrl,
    usaJobs: usaJobsFromEnv(),
    anthropic: anthropicFromEnv(),
  });
  if (failure) process.exitCode = 1;
} catch (err) {
  logger.error("fetch_run_failed", err);
  process.exitCode = 1;
} finally {
  await close();
}
