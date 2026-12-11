import {
  createLogger,
  deleteExpiredDemoAccounts,
  deleteLongClosedJobListings,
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
// collecting Match batches and retrying file deletions.
export async function runHourlyJob({ db, clock, logger = createLogger() }: HourlyJobDeps): Promise<void> {
  const now = clock.now();
  const expiredDemoAccounts = await deleteExpiredDemoAccounts(db, now);
  const oldDemoIpCounts = await deleteOldDemoIpCounts(db, now);
  // After Demo Accounts, whose Applications may be all that keeps one.
  const closedJobListings = await deleteLongClosedJobListings(db, now);
  logger.info("hourly_job_done", { expiredDemoAccounts, oldDemoIpCounts, closedJobListings });
}
