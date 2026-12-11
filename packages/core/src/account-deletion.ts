import { and, eq, inArray, isNotNull, sql } from "drizzle-orm";
import { lockAccount } from "./accounts.ts";
import type { Tx } from "./db/client.ts";
import { aiUsage, matchBatchItems, resumes, users } from "./db/schema.ts";
import { deleteQueuedFiles, queueFileDeletions } from "./file-deletions.ts";
import type { ResumeDeps } from "./resumes.ts";
import type { Viewer } from "./viewer.ts";

export type DeleteAccountResult = { ok: true } | { ok: false; refusal: "not_in_demo" };

// Deletes a User's account and everything personal in it, for good: its rows go with it (foreign
// keys cascade), and its Resume files are queued. What other accounts use stays, without its name:
// fetched Job Listings, Watched Companies and the AI usage ledger.
export async function deleteUserAccount(
  { db, clock, files }: ResumeDeps,
  viewer: Viewer,
): Promise<DeleteAccountResult> {
  // They're deleted automatically.
  if (viewer.kind === "demo") return { ok: false, refusal: "not_in_demo" };
  const paths = await db.transaction(async (tx) => {
    // So that a Resume being added is either found here, or finds no account and is discarded.
    await lockAccount(tx, viewer.userId);
    const rows = await tx
      .select({ path: resumes.blobPath })
      .from(resumes)
      .where(and(eq(resumes.userId, viewer.userId), isNotNull(resumes.blobPath)));
    const paths = rows.map((row) => row.path!);
    await queueFileDeletions(tx, paths, clock.now());
    await giveUpBatches(tx, viewer);
    await tx.delete(users).where(eq(users.id, viewer.userId));
    return paths;
  });
  await deleteQueuedFiles({ db, files }, paths);
  return { ok: true };
}

// The account's batches still waiting go with it, and nothing will collect their answers, so what was
// set aside for them is let go. One that reached Anthropic may still run, and Anthropic charges for
// what does, so its cost still counts against the whole app's limit: at the estimate, as what it
// really cost can no longer be read. One that never reached Anthropic cost nothing.
async function giveUpBatches(tx: Tx, viewer: Viewer): Promise<void> {
  const waiting = tx
    .select({ id: matchBatchItems.usageId })
    .from(matchBatchItems)
    .where(and(eq(matchBatchItems.userId, viewer.userId), eq(matchBatchItems.status, "pending")));
  await tx
    .update(aiUsage)
    .set({
      status: sql`case when ${aiUsage.anthropicId} is null then 'released' else 'settled' end::ai_usage_status`,
    })
    .where(and(inArray(aiUsage.id, waiting), eq(aiUsage.status, "reserved")));
}
