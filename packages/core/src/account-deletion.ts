import { and, eq, isNotNull } from "drizzle-orm";
import { lockAccount } from "./accounts.ts";
import { resumes, users } from "./db/schema.ts";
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
    await tx.delete(users).where(eq(users.id, viewer.userId));
    return paths;
  });
  await deleteQueuedFiles({ db, files }, paths);
  return { ok: true };
}
