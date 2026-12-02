// Test-only helpers for API integration tests.
import { createHmac } from "node:crypto";
import { createLogger, type Database } from "@ardua/core";
import { sessions } from "@ardua/core/schema";
import { eq } from "drizzle-orm";
import type { Response } from "supertest";
import { SESSION_COOKIE_NAME } from "./auth.ts";

export const TEST_AUTH_SECRET = "test-only-secret-that-is-at-least-32-characters";

// Logs each failed request's actual cause, which production logs leave out.
export const testLogger = createLogger(undefined, { codedErrorMessages: true });

// The Cookie header that replays every cookie a response set.
export function cookieHeader(res: Response): string {
  const setCookie = res.headers["set-cookie"] as unknown as string[] | undefined;
  return (setCookie ?? []).map((c) => c.split(";")[0]).join("; ");
}

// A signed session cookie for a session written straight into the database
// (createUserWithSession), signed the way Better Auth signs its own.
export function sessionCookieFor(sessionToken: string): string {
  const signature = createHmac("sha256", TEST_AUTH_SECRET).update(sessionToken).digest("base64");
  return `${SESSION_COOKIE_NAME}=${encodeURIComponent(`${sessionToken}.${signature}`)}`;
}

// The user id behind a session cookie, read from the sessions table.
export async function userIdFromCookie(db: Database, cookie: string): Promise<string> {
  const token = decodeURIComponent(cookie.split("=")[1]!).split(".")[0]!;
  const [session] = await db.select().from(sessions).where(eq(sessions.token, token));
  if (!session) throw new Error("No session for that cookie");
  return session.userId;
}
