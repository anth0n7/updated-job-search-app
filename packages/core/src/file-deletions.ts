import { eq } from "drizzle-orm";
import type { Clock } from "./clock.ts";
import type { Database, Tx } from "./db/client.ts";
import { fileDeletions } from "./db/schema.ts";
import type { ResumeFiles } from "./resume-files.ts";

// Deleting files that live outside the database. Queue them in the transaction that deletes the rows
// pointing at them, then try at once; the hourly job tries again whatever is left. So a file is never
// lost track of, and never deleted for rows that stayed.

export async function queueFileDeletions(tx: Database | Tx, paths: string[], now: Date): Promise<void> {
  if (paths.length === 0) return;
  await tx
    .insert(fileDeletions)
    .values(paths.map((path) => ({ path, queuedAt: now })))
    .onConflictDoNothing();
}

// Tries every queued file, or only these ones. One that fails stays queued.
export async function deleteQueuedFiles(
  { db, files }: { db: Database; files: ResumeFiles | null },
  only?: string[],
): Promise<{ deleted: number; left: number }> {
  const queued = only ?? (await db.select().from(fileDeletions)).map((row) => row.path);
  let deleted = 0;
  for (const path of queued) {
    try {
      if (!files) break;
      await files.delete(path);
      await db.delete(fileDeletions).where(eq(fileDeletions.path, path));
      deleted++;
    } catch {
      // Still queued. Its path names an account, so it isn't logged.
    }
  }
  return { deleted, left: queued.length - deleted };
}

// Deletes one file whose row was never made.
export async function discardFile(
  { db, clock, files }: { db: Database; clock: Clock; files: ResumeFiles },
  path: string,
): Promise<void> {
  await queueFileDeletions(db, [path], clock.now());
  await deleteQueuedFiles({ db, files }, [path]);
}
