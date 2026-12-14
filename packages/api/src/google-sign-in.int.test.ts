import { addInvite, setDisabled } from "@ardua/core";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import { applications, invites, sessions, users } from "@ardua/core/schema";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import {
  TEST_AUTH_SECRET,
  TEST_GOOGLE,
  cookieHeader,
  sessionCookieFor,
  signInWithGoogle,
  startDemo,
  testLogger,
  userIdFromCookie,
} from "./testing.ts";

let testDb: TestDatabase;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

function app({ google = true } = {}) {
  return createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    google: google ? TEST_GOOGLE : null,
    logger: testLogger,
  });
}

const DAY_MS = 24 * 60 * 60 * 1000;

describe("Sign in with Google", () => {
  it("lets an invited person in as a real User", async () => {
    await addInvite(testDb.db, "ada@example.com", clock.now());

    const res = await signInWithGoogle(app(), { email: "ada@example.com", name: "Ada Lovelace" });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("/jobs");
    const session = await request(app()).get("/api/session").set("Cookie", cookieHeader(res));
    // A new User, so the app opens setup.
    expect(session.body.viewer).toEqual({
      name: "Ada Lovelace",
      kind: "real",
      expiresAt: null,
      hasProfile: false,
    });
  });

  it("matches the invite ignoring capital letters, and records when it was used", async () => {
    await addInvite(testDb.db, "Grace.Hopper@Example.com", clock.now());

    const res = await signInWithGoogle(app(), { email: "grace.hopper@EXAMPLE.com" });

    expect(res.headers.location).toBe("/jobs");
    const [invite] = await testDb.db
      .select()
      .from(invites)
      .where(eq(invites.email, "grace.hopper@example.com"));
    expect(invite!.usedAt).toEqual(clock.now());
  });

  it("tells an uninvited person signup is invite-only, with the address they used, and makes no account", async () => {
    const res = await signInWithGoogle(app(), { email: "Stranger@example.com" });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("/#sign-in-error=invite_only&email=stranger%40example.com");
    expect(cookieHeader(res)).not.toContain("session_token");
    expect(await testDb.db.select().from(users).where(eq(users.email, "stranger@example.com"))).toEqual([]);
  });

  it("refuses an invited address that Google hasn't verified", async () => {
    await addInvite(testDb.db, "unverified@example.com", clock.now());

    const res = await signInWithGoogle(app(), { email: "unverified@example.com", emailVerified: false });

    expect(res.headers.location).toBe("/#sign-in-error=invite_only&email=unverified%40example.com");
  });

  it("sends the visitor back with 'didn't work' when Google can't be reached, and makes no account", async () => {
    await addInvite(testDb.db, "unreachable@example.com", clock.now());

    const res = await signInWithGoogle(app(), { email: "unreachable@example.com" }, "", {
      tokenEndpoint: "unreachable",
    });

    expect(res.status).toBe(302);
    expect(res.headers.location).toBe("/#sign-in-error=failed");
    expect(cookieHeader(res)).not.toContain("session_token");
    expect(await testDb.db.select().from(users).where(eq(users.email, "unreachable@example.com"))).toEqual(
      [],
    );
  });

  it("lets an existing User back in after their invite is gone, without asking again", async () => {
    await addInvite(testDb.db, "returning@example.com", clock.now());
    await signInWithGoogle(app(), { email: "returning@example.com" });
    await testDb.db.delete(invites).where(eq(invites.email, "returning@example.com"));

    const res = await signInWithGoogle(app(), { email: "returning@example.com" });

    expect(res.headers.location).toBe("/jobs");
  });
});

describe("Sign in with Google from a Demo Account", () => {
  it("deletes the demo copy and carries nothing over", async () => {
    const demoCookie = await startDemo(app());
    const demoUserId = await userIdFromCookie(testDb.db, demoCookie);
    await addInvite(testDb.db, "convert@example.com", clock.now());

    const res = await signInWithGoogle(app(), { email: "convert@example.com" }, demoCookie);

    expect(res.headers.location).toBe("/jobs");
    expect(await testDb.db.select().from(users).where(eq(users.id, demoUserId))).toEqual([]);
    expect(await testDb.db.select().from(applications).where(eq(applications.userId, demoUserId))).toEqual(
      [],
    );
    const cookie = cookieHeader(res);
    const session = await request(app()).get("/api/session").set("Cookie", cookie);
    expect(session.body.viewer).toMatchObject({ kind: "real" });
    const realUserId = await userIdFromCookie(testDb.db, cookie);
    expect(await testDb.db.select().from(applications).where(eq(applications.userId, realUserId))).toEqual(
      [],
    );
  });

  it("keeps the demo when the sign-in is refused", async () => {
    const demoCookie = await startDemo(app());

    const res = await signInWithGoogle(app(), { email: "not-invited@example.com" }, demoCookie);

    expect(res.headers.location).toContain("sign-in-error=invite_only");
    const session = await request(app()).get("/api/session").set("Cookie", demoCookie);
    expect(session.body.viewer).toMatchObject({ kind: "demo" });
  });
});

describe("a disabled account", () => {
  it("loses its sessions and can't sign in again until it's enabled", async () => {
    await addInvite(testDb.db, "paused@example.com", clock.now());
    const cookie = cookieHeader(await signInWithGoogle(app(), { email: "paused@example.com" }));

    expect(await setDisabled(testDb.db, "Paused@example.com", true)).toBe(true);

    expect((await request(app()).get("/api/job-listings").set("Cookie", cookie)).status).toBe(401);
    const refused = await signInWithGoogle(app(), { email: "paused@example.com" });
    expect(refused.headers.location).toBe("/#sign-in-error=account_disabled");

    await setDisabled(testDb.db, "paused@example.com", false);
    expect((await signInWithGoogle(app(), { email: "paused@example.com" })).headers.location).toBe("/jobs");
  });

  it("is refused on any session it still has", async () => {
    const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
    await testDb.db.update(users).set({ disabled: true }).where(eq(users.id, userId));

    const res = await request(app()).get("/api/job-listings").set("Cookie", sessionCookieFor(sessionToken));

    expect(res.status).toBe(401);
  });

  it("is reported missing when no account has that email", async () => {
    expect(await setDisabled(testDb.db, "nobody@example.com", true)).toBe(false);
  });
});

describe("where Google sign-in is off (pull-request previews)", () => {
  it("tells the browser to hide it, and refuses to start it", async () => {
    expect((await request(app()).get("/api/session")).body).toEqual({ viewer: null, signInWithGoogle: true });

    const session = await request(app({ google: false })).get("/api/session");
    expect(session.body).toEqual({ viewer: null, signInWithGoogle: false });
    expect((await request(app({ google: false })).post("/api/sign-in/google")).status).toBe(404);
  });
});

describe("sessions", () => {
  it("end at once on Sign out", async () => {
    await addInvite(testDb.db, "leaving@example.com", clock.now());
    const cookie = cookieHeader(await signInWithGoogle(app(), { email: "leaving@example.com" }));

    const res = await request(app()).post("/api/sign-out").set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(cookieHeader(res)).toContain("better-auth.session_token=");
    expect((await request(app()).get("/api/job-listings").set("Cookie", cookie)).status).toBe(401);
  });

  it("last 30 days and renew when used", async () => {
    // Signed in two days ago: due for renewal.
    const twoDaysAgo = createFakeClock(new Date(Date.now() - 2 * DAY_MS));
    const { sessionToken } = await createUserWithSession(testDb.db, twoDaysAgo);

    const res = await request(app()).get("/api/session").set("Cookie", sessionCookieFor(sessionToken));

    expect(res.body.viewer).toMatchObject({ kind: "real" });
    const [session] = await testDb.db.select().from(sessions).where(eq(sessions.token, sessionToken));
    expect(session!.expiresAt.getTime()).toBeGreaterThan(Date.now() + 29 * DAY_MS);
    expect(res.headers["set-cookie"]?.[0]).toMatch(/Max-Age=2592000/);
  });
});
