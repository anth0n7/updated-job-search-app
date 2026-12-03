import { randomBytes, randomUUID } from "node:crypto";
import type { AccountKind } from "@ardua/shared";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/client.ts";
import { sessions, users } from "../db/schema.ts";

const THIRTY_DAYS_MS = 30 * 24 * 60 * 60 * 1000;

export interface TestUser {
  userId: string;
  sessionToken: string;
  sessionExpiresAt: Date;
}

// Writes a User and a live session straight into the database.
// Test-only: there is deliberately no HTTP route that does this.
export async function createUserWithSession(
  db: Database,
  clock: Clock,
  overrides: { name?: string; email?: string; kind?: AccountKind; expiresAt?: Date } = {},
): Promise<TestUser> {
  const now = clock.now();
  const userId = randomUUID();
  await db.insert(users).values({
    id: userId,
    name: overrides.name ?? "Test User",
    email: overrides.email ?? `${userId}@example.test`,
    emailVerified: true,
    kind: overrides.kind ?? "real",
    expiresAt: overrides.expiresAt ?? null,
    createdAt: now,
    updatedAt: now,
  });

  const sessionToken = randomBytes(24).toString("base64url");
  const sessionExpiresAt = new Date(now.getTime() + THIRTY_DAYS_MS);
  await db.insert(sessions).values({
    id: randomUUID(),
    token: sessionToken,
    userId,
    expiresAt: sessionExpiresAt,
    createdAt: now,
    updatedAt: now,
  });

  return { userId, sessionToken, sessionExpiresAt };
}
