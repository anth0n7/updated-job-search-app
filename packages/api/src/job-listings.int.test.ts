import { jobListings, matches, sessions, users } from "@ardua/core/schema";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type { JobCard } from "@ardua/shared";
import { and, count, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import {
  TEST_AUTH_SECRET,
  cookieHeader,
  sessionCookieFor,
  startDemo,
  userIdFromCookie,
  testLogger,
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

function app() {
  return createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    logger: testLogger,
  });
}

async function feed(cookie: string, tab = "for-you") {
  const res = await request(app()).get(`/api/job-listings?tab=${tab}`).set("Cookie", cookie);
  expect(res.status).toBe(200);
  return res.body as { jobListings: JobCard[]; counts: Record<string, number> };
}

const HOUR_MS = 60 * 60 * 1000;
const byTitle = (cards: JobCard[], title: string) => cards.find((c) => c.title === title)!;

describe("GET /api/job-listings", () => {
  it("needs a signed-in account", async () => {
    const res = await request(app()).get("/api/job-listings");

    expect(res.status).toBe(401);
  });

  it("rejects an unknown tab with 400", async () => {
    const res = await request(app())
      .get("/api/job-listings?tab=everything")
      .set("Cookie", await startDemo(app()));

    expect(res.status).toBe(400);
  });

  it("ranks For you by label, then target roles, then fewest missed must-haves, then newest", async () => {
    const { jobListings: cards } = await feed(await startDemo(app()));

    const strong = cards.filter((c) => c.match!.label === "strong").map((c) => c.title);
    expect(strong).toEqual([
      "Frontend Developer I", // 0 missed, 9h
      "Associate Software Engineer", // 0 missed, 26h
      "Junior Web Developer", // 0 missed, 4d
      "Junior Software Engineer", // 1 missed, 2h
      "Full-Stack Developer, Early Career", // 1 missed, 2d
      "Software Engineer I (New Grad)", // 1 missed, 6d
    ]);
    const good = cards.filter((c) => c.match!.label === "good").map((c) => c.title);
    expect(good).toEqual([
      "Junior Frontend Engineer", // target, 2 missed, 1h
      "Frontend Developer", // target, 2 missed, 5h
      "Associate Full-Stack Engineer", // target, 2 missed, 20h
      "Web Developer", // target, 2 missed, 44h
      "Software Developer", // target, 2 missed, 70h
      "Junior Developer Advocate", // related, 0 missed
      "QA Automation Engineer I", // related, 1 missed, 34h
      "Technical Support Engineer", // related, 1 missed, 60h
      "Junior Data Engineer", // related, 1 missed, 30d
    ]);
    const labels = cards.map((c) => c.match!.label);
    expect(labels.indexOf("possible")).toBeGreaterThan(labels.lastIndexOf("good"));
    expect(labels.indexOf("stretch")).toBeGreaterThan(labels.lastIndexOf("possible"));
    expect(labels.indexOf("unlikely")).toBeGreaterThan(labels.lastIndexOf("stretch"));
    // Location conflicts are kept out of For you, whatever their label.
    expect(cards.map((c) => c.companyName)).not.toContain("Saltmarsh Games");
  });

  it("shows each card's details, warning tags, and the Stage of an Application", async () => {
    const { jobListings: cards } = await feed(await startDemo(app()));

    expect(byTitle(cards, "Junior Software Engineer")).toMatchObject({
      companyName: "Brightline Health",
      companyDomain: null,
      locationText: "United States",
      workMode: "remote",
      salaryText: "$78k – $92k",
      match: { label: "strong", warnings: [], conflictQuote: null },
      applicationStage: "applied",
    });
    expect(byTitle(cards, "Junior Web Developer").salaryText).toBeNull();
    expect(byTitle(cards, "Frontend Developer").match!.warnings).toEqual(["Check location"]);
    expect(byTitle(cards, "Software Developer").match!.warnings).toEqual(["Check location", "Check this"]);
    expect(byTitle(cards, "Software Engineer I (New Grad)").match!.warnings).toEqual([
      "Scored before your Profile changed",
    ]);
    expect(byTitle(cards, "Junior Application Developer").match!.label).toBe("possible");
  });

  it("lists location conflicts under Probably not for you, with the listing's words", async () => {
    const { jobListings: cards, counts } = await feed(await startDemo(app()), "not-for-you");

    expect(cards.map((c) => c.companyName).sort()).toEqual([
      "Granite Systems",
      "Ridgeway Media",
      "Saltmarsh Games",
    ]);
    expect(byTitle(cards, "Frontend Engineer").match!.conflictQuote).toBe(
      "Remote, but you must live in British Columbia, Canada.",
    );
    expect(counts["not-for-you"]).toBe(3);
  });

  it("shows a first-time visitor the Job Listings that arrived in the last 3 days under New, newest first", async () => {
    const { jobListings: cards, counts } = await feed(await startDemo(app()), "new");

    expect(cards.slice(0, 3).map((c) => c.title)).toEqual([
      "Junior Frontend Engineer", // 1h
      "Junior Software Engineer", // 2h
      "Frontend Developer", // 5h
    ]);
    const threeDaysAgo = clock.now().getTime() - 3 * 24 * 60 * 60 * 1000;
    expect(cards.every((c) => new Date(c.postedAt).getTime() >= threeDaysAgo)).toBe(true);
    expect(counts.new).toBe(cards.length);
    expect(counts["for-you"]).toBeGreaterThan(counts.new!);
  });

  it("lists under New what arrived since the visit before, for the whole of a visit", async () => {
    const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
    const cookie = sessionCookieFor(sessionToken);
    const arrives = async (title: string, { scored = true } = {}) => {
      const [row] = await testDb.db
        .insert(jobListings)
        .values({
          title,
          companyName: "Acme",
          kind: "fetched",
          postedAt: clock.now(),
          createdAt: clock.now(),
        })
        .returning({ id: jobListings.id });
      if (scored) await scores(row!.id);
      return row!.id;
    };
    const scores = async (jobListingId: string) => {
      await testDb.db.insert(matches).values({
        userId,
        jobListingId,
        label: "good",
        isLoose: false,
        isTargetRole: true,
        missedMustHaves: 0,
        hasConflict: false,
        checklistVersion: 1,
        checklist: {
          version: 1,
          work: "target",
          location: "ok",
          locationQuote: "",
          contradictory: false,
          summary: "",
          requirements: [],
        },
        scoredAt: clock.now(),
        firstScoredAt: clock.now(),
      });
    };
    const newTitles = async () => (await feed(cookie, "new")).jobListings.map((c) => c.title);

    await arrives("Before the first visit");
    expect(await newTitles()).toEqual(["Before the first visit"]);

    clock.advance(10 * 60 * 1000);
    await arrives("During the first visit");
    await feed(cookie, "for-you");
    expect(await newTitles()).toEqual(["During the first visit", "Before the first visit"]);

    clock.advance(5 * HOUR_MS);
    await arrives("While away");
    expect(await newTitles()).toEqual(["While away"]);
    expect((await feed(cookie)).counts.new).toBe(1);

    clock.advance(5 * HOUR_MS);
    expect(await newTitles()).toEqual([]);

    // Scored by a batch only after the next visit began: it reaches the feed then, so it's still news.
    const late = await arrives("Scored late", { scored: false });
    clock.advance(5 * HOUR_MS);
    expect(await newTitles()).toEqual([]);
    clock.advance(10 * 60 * 1000);
    await scores(late);
    clock.advance(5 * HOUR_MS);
    expect(await newTitles()).toEqual(["Scored late"]);
  });
});

describe("account separation", () => {
  it("never shows sample Job Listings to a real User, even one with a Match on one", async () => {
    const demoCookie = await startDemo(app());
    const real = await createUserWithSession(testDb.db, clock);
    const [sample] = await testDb.db
      .select()
      .from(jobListings)
      .where(eq(jobListings.kind, "sample"))
      .limit(1);
    const [demoMatch] = await testDb.db
      .select()
      .from(matches)
      .where(
        and(
          eq(matches.userId, await userIdFromCookie(testDb.db, demoCookie)),
          eq(matches.jobListingId, sample!.id),
        ),
      );
    await testDb.db.insert(matches).values({ ...demoMatch!, id: undefined, userId: real.userId });

    const body = await feed(sessionCookieFor(real.sessionToken));

    expect(body.jobListings).toEqual([]);
    expect(body.counts).toEqual({ "for-you": 0, new: 0, "not-for-you": 0 });
  });

  it("keeps each Demo Account's rows to itself", async () => {
    const aliceCookie = await startDemo(app());
    const bobCookie = await startDemo(app());
    const alice = await userIdFromCookie(testDb.db, aliceCookie);
    const bob = await userIdFromCookie(testDb.db, bobCookie);
    expect(alice).not.toBe(bob);

    // Alice's copy changes; Bob's must not. Matches are edited in the database because no
    // endpoint changes one until live scoring (#22). Applications are covered through the
    // API in applications.int.test.ts.
    await testDb.db.update(matches).set({ label: "unlikely" }).where(eq(matches.userId, alice));

    const bobCards = (await feed(bobCookie)).jobListings;
    expect(byTitle(bobCards, "Junior Software Engineer")).toMatchObject({ match: { label: "strong" } });
    const aliceCards = (await feed(aliceCookie)).jobListings;
    expect(byTitle(aliceCards, "Junior Software Engineer")).toMatchObject({ match: { label: "unlikely" } });

    // Hand-added Job Listings are private to each copy.
    const handAdded = await testDb.db
      .select({ owner: jobListings.ownerUserId })
      .from(jobListings)
      .where(eq(jobListings.kind, "hand_added"));
    expect(handAdded.filter((r) => r.owner === alice)).toHaveLength(2);
    expect(handAdded.filter((r) => r.owner === bob)).toHaveLength(2);
  });
});

describe("returning to the demo", () => {
  it("resumes the same Demo Account in the same browser instead of making another", async () => {
    const first = await request(app()).post("/api/demo");
    const cookie = cookieHeader(first);
    const [before] = await testDb.db.select({ value: count() }).from(users);

    const again = await request(app()).post("/api/demo").set("Cookie", cookie);

    expect(again.status).toBe(200);
    expect(again.body).toEqual({ resumed: true, expiresAt: first.body.expiresAt });
    const [after] = await testDb.db.select({ value: count() }).from(users);
    expect(after!.value).toBe(before!.value);
    expect((await feed(cookie)).jobListings.length).toBeGreaterThan(0);
  });
});

describe("sample dates", () => {
  it("dates each Demo Account's sample Job Listings from its own creation, untouched by later demos", async () => {
    const firstCookie = await startDemo(app());
    const firstCreated = clock.now().getTime();
    clock.advance(5 * HOUR_MS);
    const secondCookie = await startDemo(app());
    const secondCreated = clock.now().getTime();

    const postedFirst = byTitle((await feed(firstCookie)).jobListings, "Junior Software Engineer").postedAt;
    const postedSecond = byTitle((await feed(secondCookie)).jobListings, "Junior Software Engineer").postedAt;

    // The sample data says this listing was posted 2 hours before the demo began.
    expect(postedFirst).toBe(new Date(firstCreated - 2 * HOUR_MS).toISOString());
    expect(postedSecond).toBe(new Date(secondCreated - 2 * HOUR_MS).toISOString());
  });
});

describe("test harness", () => {
  it("creates a User with a 30-day session dated by the fake clock", async () => {
    const fixed = createFakeClock(new Date("2026-12-01T12:00:00Z"));
    const account = await createUserWithSession(testDb.db, fixed);

    const [session] = await testDb.db.select().from(sessions).where(eq(sessions.token, account.sessionToken));
    expect(session?.userId).toBe(account.userId);
    expect(session?.expiresAt.toISOString()).toBe("2026-12-31T12:00:00.000Z");
  });
});
