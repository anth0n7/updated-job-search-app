import {
  createLogger,
  deleteExpiredDemoAccounts,
  deleteOldDemoIpCounts,
  type Clock,
  type Database,
  type Logger,
} from "@ardua/core";

export interface HourlyJobDeps {
  db: Database;
  clock: Clock;
  logger?: Logger;
}

// The hourly job (GitHub Actions, .github/workflows/hourly.yml). Later tickets add
// collecting Match batches, retrying file deletions, and deleting long-closed Job Listings.
export async function runHourlyJob({ db, clock, logger = createLogger() }: HourlyJobDeps): Promise<void> {
  const now = clock.now();
  const expiredDemoAccounts = await deleteExpiredDemoAccounts(db, now);
  const oldDemoIpCounts = await deleteOldDemoIpCounts(db, now);
  logger.info("hourly_job_done", { expiredDemoAccounts, oldDemoIpCounts });
}
