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
  const pair = cookie
    .split("; ")
    .find((c) => c.startsWith(`${SESSION_COOKIE_NAME}=`) && c.length > SESSION_COOKIE_NAME.length + 1);
  if (!pair) throw new Error("No session cookie");
  const token = decodeURIComponent(pair.slice(SESSION_COOKIE_NAME.length + 1)).split(".")[0]!;
  const [session] = await db.select().from(sessions).where(eq(sessions.token, token));
  if (!session) throw new Error("No session for that cookie");
  return session.userId;
}

// Google sign-in -------------------------------------------------------------

// A Google OAuth client for tests. Nothing here ever reaches Google: signInWithGoogle fakes
// its token endpoint.
export const TEST_GOOGLE = { clientId: "test-client-id", clientSecret: "test-client-secret" };

const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";

export interface GoogleProfile {
  email: string;
  // Google says whether it has verified the address. Defaults to true.
  emailVerified?: boolean;
  name?: string;
  // Google's id for the account. Defaults to one derived from the email.
  sub?: string;
}

// An ID token as Google's token endpoint returns it. Better Auth reads the claims of a token from
// the code exchange without checking its signature, so this one is unsigned.
function fakeIdToken(profile: GoogleProfile): string {
  const part = (o: object) => Buffer.from(JSON.stringify(o)).toString("base64url");
  const now = Math.floor(Date.now() / 1000);
  return `${part({ alg: "none", typ: "JWT" })}.${part({
    iss: "https://accounts.google.com",
    aud: TEST_GOOGLE.clientId,
    sub: profile.sub ?? `google-${profile.email}`,
    email: profile.email,
    email_verified: profile.emailVerified ?? true,
    name: profile.name ?? "Invited Person",
    iat: now,
    exp: now + 3600,
  })}.`;
}

// Runs a whole Google sign-in against the app: Sign in with Google, then Google sending the
// browser back with a code. Only Google's token endpoint is faked, answering with `profile`,
// or, with `tokenEndpoint: "unreachable"`, failing the way fetch does when the network is down.
// `cookie` is the browser's cookies before it started (a Demo Account's, for example).
// Returns the callback response: a redirect, with the session cookie when sign-in worked.
export async function signInWithGoogle(
  app: Express,
  profile: GoogleProfile,
  cookie = "",
  { tokenEndpoint = "answers" }: { tokenEndpoint?: "answers" | "unreachable" } = {},
): Promise<Response> {
  const start = await request(app).post("/api/sign-in/google").set("Cookie", cookie);
  if (start.status !== 303) throw new Error(`Starting Google sign-in failed with ${start.status}`);
  const state = new URL(start.headers.location!).searchParams.get("state");
  const cookies = [cookie, cookieHeader(start)].filter(Boolean).join("; ");

  const realFetch = globalThis.fetch;
  globalThis.fetch = async (input, init) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.startsWith(GOOGLE_TOKEN_URL)) return realFetch(input, init);
    if (tokenEndpoint === "unreachable") throw new TypeError("fetch failed");
    return Response.json({
      access_token: "fake-access-token",
      id_token: fakeIdToken(profile),
      token_type: "Bearer",
      expires_in: 3600,
      scope: "openid email profile",
    });
  };
  try {
    return await request(app)
      .get(`/api/auth/callback/google?code=fake-code&state=${state}`)
      .set("Cookie", cookies);
  } finally {
    globalThis.fetch = realFetch;
  }
}
