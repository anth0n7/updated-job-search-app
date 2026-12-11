import {
  collectMatchBatches,
  createAiGateway,
  sendMatchBatches,
  createLogger,
  deleteExpiredDemoAccounts,
  deleteLongClosedJobListings,
  deleteOldMatchBatches,
  deleteOldDemoIpCounts,
  deleteQueuedFiles,
  type AnthropicClients,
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
  // Anthropic, for scoring Matches. Null (no key) leaves them for a later run.
  anthropic?: AnthropicClients | null;
  logger?: Logger;
}

// The hourly job (GitHub Actions, .github/workflows/hourly.yml): tidies up, then
// collects Match batches that are ready and sends any more that are needed.
export async function runHourlyJob({
  db,
  clock,
  files = null,
  anthropic = null,
  logger = createLogger(),
}: HourlyJobDeps): Promise<void> {
  const now = clock.now();
  const expiredDemoAccounts = await deleteExpiredDemoAccounts(db, now);
  const oldDemoIpCounts = await deleteOldDemoIpCounts(db, now);
  // After Demo Accounts, whose Applications may be all that keeps one.
  const closedJobListings = await deleteLongClosedJobListings(db, now);
  const queued = await deleteQueuedFiles({ db, files });
  const oldMatchBatches = await deleteOldMatchBatches(db, now);
  logger.info("hourly_job_done", {
    expiredDemoAccounts,
    oldDemoIpCounts,
    closedJobListings,
    oldMatchBatches,
    filesDeleted: queued.deleted,
    filesLeft: queued.left,
  });
  const ai = createAiGateway({ db, clock, clients: anthropic, logger });
  if (anthropic) await collectMatchBatches({ db, clock, ai, logger });
  await sendMatchBatches({ db, clock, ai, logger });
  // Files someone deleted would otherwise wait for ever without anyone knowing.
  if (queued.left > 0 && !files) {
    throw new Error("Files are waiting to be deleted, but BLOB_READ_WRITE_TOKEN isn't set");
  }
}
