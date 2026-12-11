import { and, eq, isNull } from "drizzle-orm";
import type { Database, Tx } from "./db/client.ts";
import { invites, sessions, users } from "./db/schema.ts";

// Invites are matched ignoring capital letters.
const normalize = (email: string) => email.trim().toLowerCase();

// Adds an email to the invite list. Adding one that's already there changes nothing.
export async function addInvite(db: Database, email: string, now: Date): Promise<void> {
  await db
    .insert(invites)
    .values({ email: normalize(email), createdAt: now })
    .onConflictDoNothing();
}

// Removes an email from the invite list. Returns false when it wasn't there. An account the
// invite already made stays.
export async function removeInvite(db: Database, email: string): Promise<boolean> {
  const removed = await db
    .delete(invites)
    .where(eq(invites.email, normalize(email)))
    .returning({ email: invites.email });
  return removed.length > 0;
}

export async function listInvites(db: Database) {
  return db.select().from(invites).orderBy(invites.email);
}

// Whether a new real account may be made for this email.
export async function isInvited(db: Database, email: string): Promise<boolean> {
  const [invite] = await db
    .select()
    .from(invites)
    .where(eq(invites.email, normalize(email)));
  return !!invite;
}

// Records that an invite made its account.
export async function markInviteUsed(db: Database, email: string, now: Date): Promise<void> {
  await db
    .update(invites)
    .set({ usedAt: now })
    .where(and(eq(invites.email, normalize(email)), isNull(invites.usedAt)));
}

// Disables or re-enables a real account by its email. Disabling ends every session at once, and
// Google sign-in refuses a disabled account (packages/api/src/auth.ts). Returns false when no
// account has that email.
export async function setDisabled(db: Database, email: string, disabled: boolean): Promise<boolean> {
  return db.transaction(async (tx) => {
    const [user] = await tx
      .update(users)
      .set({ disabled })
      .where(and(eq(users.email, normalize(email)), eq(users.kind, "real")))
      .returning({ id: users.id });
    if (!user) return false;
    if (disabled) await tx.delete(sessions).where(eq(sessions.userId, user.id));
    return true;
  });
}

// Sets a real account's monthly AI limit, which may also make it the owner's. Returns false when
// no account has that email.
export async function setAiLimit(
  db: Database,
  email: string,
  limitMicroUsd: number,
  owner?: { isOwner: true },
): Promise<boolean> {
  const updated = await db
    .update(users)
    .set({ monthlyAiLimitMicroUsd: limitMicroUsd, ...owner })
    .where(and(eq(users.email, normalize(email)), eq(users.kind, "real")))
    .returning({ id: users.id });
  return updated.length > 0;
}

// Holds an account's row until the transaction ends, so changes that depend on what else the account
// has (how many Resumes, which is Primary) take turns.
export async function lockAccount(tx: Tx, userId: string): Promise<void> {
  await tx.select({ id: users.id }).from(users).where(eq(users.id, userId)).for("update");
}

// Whether the account behind this user id is disabled.
export async function isDisabled(db: Database, userId: string): Promise<boolean> {
  const [user] = await db.select({ disabled: users.disabled }).from(users).where(eq(users.id, userId));
  return user?.disabled ?? false;
}
