// Runs the hourly job once against DATABASE_URL. Exits non-zero on failure, so the
// GitHub Actions run shows red.
import {
  anthropicFromEnv,
  connectDatabase,
  createLogger,
  logUncaughtErrors,
  loadLocalEnv,
  requireEnv,
  resumeFilesFromEnv,
  systemClock,
} from "@ardua/core";
import { runHourlyJob } from "./hourly.ts";

const logger = createLogger();
logUncaughtErrors(logger);
loadLocalEnv();
const { db, close } = connectDatabase(requireEnv("DATABASE_URL"));
try {
  await runHourlyJob({
    db,
    clock: systemClock,
    files: resumeFilesFromEnv(),
    anthropic: anthropicFromEnv(),
    logger,
  });
} catch (err) {
  logger.error("hourly_job_failed", err);
  process.exitCode = 1;
} finally {
  await close();
}
