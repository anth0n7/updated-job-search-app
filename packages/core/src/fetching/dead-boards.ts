import { and, eq, isNull } from "drizzle-orm";
import type { Database } from "../db/client.ts";
import { jobListingSources, watchedCompanies } from "../db/schema.ts";
import { closeSources, takeTurnsSaving } from "./closing.ts";
import type { WatchedCompany } from "./save-board.ts";

// A board answering "not found" for this long is dead: no longer fetched.
const DEAD_AFTER_MS = 3 * 24 * 60 * 60 * 1000;

// Records that a board wasn't found. Once it's dead, the company is made inactive and its Job
// Listings close; `closed` is how many. Finding the board again (saveBoard) starts the 3 days over;
// other errors neither count nor do that.
export function recordNotFound(
  db: Database,
  { id }: Pick<WatchedCompany, "id">,
  now: Date,
): Promise<{ dead: boolean; closed: number }> {
  return db.transaction(async (tx) => {
    await takeTurnsSaving(tx);
    const isCompany = eq(watchedCompanies.id, id);
    const [company] = await tx.select().from(watchedCompanies).where(isCompany).for("update");
    const notFoundSince = company!.notFoundSince ?? now;
    const dead = now.getTime() - notFoundSince.getTime() >= DEAD_AFTER_MS;
    await tx
      .update(watchedCompanies)
      .set({ notFoundSince, ...(dead ? { status: "inactive" as const } : {}) })
      .where(isCompany);
    if (!dead) return { dead, closed: 0 };

    const { provider, board } = company!;
    const open = await tx
      .select({ id: jobListingSources.id, jobListingId: jobListingSources.jobListingId })
      .from(jobListingSources)
      .where(
        and(
          eq(jobListingSources.provider, provider),
          eq(jobListingSources.board, board),
          isNull(jobListingSources.closedAt),
        ),
      );
    await closeSources(tx, open, now);
    return { dead, closed: open.length };
  });
}
