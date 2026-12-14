import { and, eq } from "drizzle-orm";
import type { Tx } from "./db/client.ts";
import { resumes } from "./db/schema.ts";
import { markForRescoring } from "./matches.ts";

// Makes one of a User's Resumes the Primary one. Every Match is judged from it, so they all need
// scoring again. The caller holds the account (lockAccount) and knows the Resume is the User's.
// Says whether it changed.
export async function setPrimaryResume(tx: Tx, userId: string, id: string): Promise<boolean> {
  const own = eq(resumes.userId, userId);
  const [primary] = await tx
    .select({ id: resumes.id })
    .from(resumes)
    .where(and(own, eq(resumes.isPrimary, true)));
  if (primary?.id === id) return false;
  // One at a time: the database allows only one Primary Resume.
  await tx.update(resumes).set({ isPrimary: false }).where(own);
  await tx
    .update(resumes)
    .set({ isPrimary: true })
    .where(and(own, eq(resumes.id, id)));
  await markForRescoring(tx, userId);
  return true;
}
