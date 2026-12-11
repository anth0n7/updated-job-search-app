import {
  createLogger,
  deleteExpiredDemoAccounts,
  deleteLongClosedJobListings,
  deleteOldDemoIpCounts,
  deleteQueuedFiles,
  type Clock,
  type Database,
  type Logger,
  type ResumeFiles,
} from "@ardua/core";

export interface HourlyJobDeps {
  db: Database;
  clock: Clock;
  // Where uploaded Resume files are kept. Null when this run can't reach it.
  files?: ResumeFiles | null;
  logger?: Logger;
}

// The hourly job (GitHub Actions, .github/workflows/hourly.yml). A later ticket adds
// collecting Match batches.
export async function runHourlyJob({
  db,
  clock,
  files = null,
  logger = createLogger(),
}: HourlyJobDeps): Promise<void> {
  const now = clock.now();
  const expiredDemoAccounts = await deleteExpiredDemoAccounts(db, now);
  const oldDemoIpCounts = await deleteOldDemoIpCounts(db, now);
  // After Demo Accounts, whose Applications may be all that keeps one.
  const closedJobListings = await deleteLongClosedJobListings(db, now);
  const queued = await deleteQueuedFiles({ db, files });
  logger.info("hourly_job_done", {
    expiredDemoAccounts,
    oldDemoIpCounts,
    closedJobListings,
    filesDeleted: queued.deleted,
    filesLeft: queued.left,
  });
  // Files someone deleted would otherwise wait for ever without anyone knowing.
  if (queued.left > 0 && !files) {
    throw new Error("Files are waiting to be deleted, but BLOB_READ_WRITE_TOKEN isn't set");
  }
}
