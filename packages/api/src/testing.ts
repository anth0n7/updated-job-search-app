// Test-only helpers for API integration tests.
import { createHmac } from "node:crypto";
import { createLogger, type Database } from "@ardua/core";
import { sessions } from "@ardua/core/schema";
import { eq } from "drizzle-orm";
import type { Express } from "express";
import request, { type Response } from "supertest";
import { SESSION_COOKIE_NAME } from "./auth.ts";

export const TEST_AUTH_SECRET = "test-only-secret-that-is-at-least-32-characters";

// Logs each failed request's actual cause, which production logs leave out.
export const testLogger = createLogger(undefined, { codedErrorMessages: true });

let nextAddress = 1;

// A client address no other test request has used, so creation limits per address
// don't trip tests that start many Demo Accounts.
export function freshClientAddress(): string {
  const n = nextAddress++;
  return `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}`;
}

// Starts a Demo Account from a fresh client address and returns its Cookie header.
export async function startDemo(app: Express): Promise<string> {
  const res = await request(app).post("/api/demo").set("X-Real-IP", freshClientAddress());
  if (res.status !== 201) throw new Error(`Starting a demo failed with ${res.status}`);
  return cookieHeader(res);
}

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
