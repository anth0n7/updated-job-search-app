import { createLogger, fetchAll } from "@ardua/core";
import { applications, jobListings, matches, resumes, watchedCompanies } from "@ardua/core/schema";
import {
  createFakeAnthropic,
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  createUserWithSession,
  greenhouseJob,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type { ApplicationDetails, ApplicationRow, JobDetails } from "@ardua/shared";
import { eq } from "drizzle-orm";
import request from "supertest";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { freshClientAddress, sessionCookieFor, startDemo, TEST_AUTH_SECRET, testLogger } from "./testing.ts";

// What an Application keeps when its Job Listing changes or closes.

const HOUR_MS = 60 * 60 * 1000;
let testDb: TestDatabase;
let clock: ReturnType<typeof createFakeClock>;
let sources: ReturnType<typeof createFakeJobSources>;
let anthropic: ReturnType<typeof createFakeAnthropic>;

beforeEach(async () => {
  testDb = await createTestDatabase();
  clock = createFakeClock(new Date());
  sources = createFakeJobSources();
  anthropic = createFakeAnthropic();
  await testDb.db
    .insert(watchedCompanies)
    .values({ provider: "greenhouse", board: "acme", companyName: "Acme" });
});
afterEach(async () => {
  await testDb.destroy();
});

const app = () =>
  createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    anthropic: anthropic.clients,
    logger: testLogger,
  });

const ORIGINAL =
  "Build the billing service with us. " + "You have shipped TypeScript to production. ".repeat(5);
const REWORDED = "Build the search service with us. " + "You have shipped Rust to production. ".repeat(6);
const listing = (over: Record<string, unknown> = {}) =>
  greenhouseJob(1, { title: "Billing Engineer", content: `<p>${ORIGINAL}</p>`, ...over });
const reworded = () =>
  listing({
    title: "Search Engineer",
    content: `<p>${REWORDED}</p>`,
    location: { name: "Denver, CO" },
    absolute_url: "https://boards.greenhouse.io/acme/jobs/1-moved",
  });

// The next fetch run, an hour on, finding these on the board.
async function fetchFinds(...jobs: unknown[]) {
  clock.advance(HOUR_MS);
  sources.answer("acme", { json: { jobs } });
  await fetchAll({
    db: testDb.db,
    clock,
    fetcher: sources.fetcher,
    wait: async () => {},
    logger: createLogger(() => {}),
    runUrl: null,
  });
  return clock.now().toISOString();
}

// A signed-in User with a Profile, a Primary Resume, and the one fetched Job Listing saved.
async function userWithSaved() {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
  const cookie = sessionCookieFor(sessionToken);
  await request(app())
    .post("/api/profile")
    .set("Cookie", cookie)
    .send({
      homeCity: "Austin",
      homeState: "TX",
      targetTitles: ["Billing Engineer"],
      level: "mid",
      workModes: ["remote", "hybrid", "on_site"],
      acceptablePlaces: ["Austin, TX"],
      employmentTypes: ["full_time"],
      skills: [{ name: "TypeScript" }],
    })
    .expect(201);
  await testDb.db.insert(resumes).values({
    userId,
    fileName: "resume.pdf",
    fileType: "application/pdf",
    sizeBytes: 1,
    extractedText: "TypeScript",
    redactedText: "TypeScript",
    isPrimary: true,
    createdAt: clock.now(),
  });
  const [job] = await testDb.db.select().from(jobListings).where(eq(jobListings.kind, "fetched"));
  const saved = await request(app())
    .post("/api/applications")
    .set("Cookie", cookie)
    .send({ jobListingId: job!.id })
    .expect(201);
  return { userId, cookie, jobId: job!.id, applicationId: saved.body.id as string };
}
type Saver = Awaited<ReturnType<typeof userWithSaved>>;

const answer = (summary: string) => ({
  answer: {
    work: "target",
    location: "ok",
    locationQuote: "",
    contradictory: false,
    requirements: [],
    summary,
  },
});
const score = (u: Saver) =>
  request(app())
    .post(`/api/job-listings/${u.jobId}/score`)
    .set("Cookie", u.cookie)
    .set("X-Real-IP", freshClientAddress())
    .expect(200);
// Re-scoring: the User's Match now says something else.
async function rescored(u: Saver, summary: string) {
  const [row] = await testDb.db.select().from(matches).where(eq(matches.userId, u.userId));
  await testDb.db
    .update(matches)
    .set({ label: "unlikely", checklist: { ...row!.checklist, summary } })
    .where(eq(matches.id, row!.id));
}
const moveTo = (u: Saver, stage: string) =>
  request(app())
    .post(`/api/applications/${u.applicationId}/stage-changes`)
    .set("Cookie", u.cookie)
    .send({ stage })
    .expect(201);
const redate = (u: Saver, changeId: string, at: string) =>
  request(app())
    .patch(`/api/applications/${u.applicationId}/stage-changes/${changeId}`)
    .set("Cookie", u.cookie)
    .send({ at })
    .expect(200);
const open = async (u: Saver) =>
  (await request(app()).get(`/api/job-listings/${u.jobId}`).set("Cookie", u.cookie).expect(200))
    .body as JobDetails;
const row = async (u: Saver) =>
  (await request(app()).get("/api/applications").set("Cookie", u.cookie).expect(200)).body
    .applications[0] as ApplicationRow;

describe("an Application's copy of its Job Listing", () => {
  it("is kept as it was at Applied, with the date the listing changed", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    await moveTo(user, "applied");
    expect(await open(user)).toMatchObject({ title: "Billing Engineer", listingChangedAt: null });

    const changedAt = await fetchFinds(reworded());

    expect(await open(user)).toMatchObject({
      title: "Billing Engineer",
      companyName: "Acme",
      locationText: "Austin, TX",
      description: ORIGINAL.trim(),
      originalUrl: "https://boards.greenhouse.io/acme/jobs/1",
      listingChangedAt: changedAt,
      closedAt: null,
    });
    expect(await row(user)).toMatchObject({
      jobListing: { title: "Billing Engineer", locationText: "Austin, TX", listingChangedAt: changedAt },
    });
  });

  it("keeps updating while Saved, and other Users always see the Job Listing as it now is", async () => {
    await fetchFinds(listing());
    const saver = await userWithSaved();
    const applied = await userWithSaved();
    await moveTo(applied, "applied");

    await fetchFinds(reworded());

    const now = { title: "Search Engineer", description: REWORDED.trim(), listingChangedAt: null };
    expect(await open(saver)).toMatchObject(now);
    expect(await row(saver)).toMatchObject({
      jobListing: { title: "Search Engineer", locationText: "Denver, CO", listingChangedAt: null },
    });

    // Applying now keeps the new wording, which hasn't changed since.
    await moveTo(saver, "applied");
    expect(await open(saver)).toMatchObject(now);
  });

  it("isn't replaced by later Stages, and updates again if moved back to Saved", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    await moveTo(user, "applied");
    await fetchFinds(reworded());

    await moveTo(user, "interviewing");
    expect((await open(user)).title).toBe("Billing Engineer");
    await moveTo(user, "rejected");
    expect((await open(user)).title).toBe("Billing Engineer");

    await moveTo(user, "saved");
    expect(await open(user)).toMatchObject({ title: "Search Engineer", listingChangedAt: null });
  });

  it("is also frozen by a Stage change corrected to Applied", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    const details = await request(app())
      .get(`/api/applications/${user.applicationId}`)
      .set("Cookie", user.cookie);
    await request(app())
      .patch(`/api/applications/${user.applicationId}/stage-changes/${details.body.timeline[0].id}`)
      .set("Cookie", user.cookie)
      .send({ stage: "applied" })
      .expect(200);

    await fetchFinds(reworded());

    expect((await open(user)).title).toBe("Billing Engineer");
  });

  it("is set aside, not lost, when correcting the date of Applied puts it back at Saved", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    anthropic.script(answer("First."));
    await score(user);
    clock.advance(1000);
    const applied = await moveTo(user, "applied");
    const change = (applied.body as ApplicationDetails).timeline.at(-1)!;
    const label = (await row(user)).matchLabel;
    const changedAt = await fetchFinds(reworded());
    await rescored(user, "Second.");

    // Dated before the Job Listing was saved here, so Saved is current: it shows as it now is.
    await redate(user, change.id, new Date(Date.parse(change.at) - 24 * HOUR_MS).toISOString());
    expect(await open(user)).toMatchObject({
      applicationStage: "saved",
      title: "Search Engineer",
      listingChangedAt: null,
      match: { label: "unlikely", summary: "Second." },
    });
    expect(await row(user)).toMatchObject({
      matchLabel: "unlikely",
      jobListing: { title: "Search Engineer", locationText: "Denver, CO", listingChangedAt: null },
    });

    await redate(user, change.id, change.at);
    expect(await open(user)).toMatchObject({
      applicationStage: "applied",
      title: "Billing Engineer",
      description: ORIGINAL.trim(),
      listingChangedAt: changedAt,
      match: { label, summary: "First." },
    });
    expect(await row(user)).toMatchObject({ matchLabel: label, jobListing: { title: "Billing Engineer" } });
  });

  it("comes back when the User picks Applied again after such a correction", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    clock.advance(1000);
    const change = ((await moveTo(user, "applied")).body as ApplicationDetails).timeline.at(-1)!;
    await fetchFinds(listing({ title: "Search Engineer", content: `<p>${REWORDED}</p>` }));
    await redate(user, change.id, new Date(Date.parse(change.at) - 24 * HOUR_MS).toISOString());

    // Scored while Saved, on the wording it now has. The copy set aside doesn't take that Match.
    anthropic.script(answer("Of the new wording."));
    await score(user);
    expect(JSON.stringify(anthropic.calls[0]!.params)).toContain("search service");
    const [kept] = await testDb.db.select().from(applications).where(eq(applications.id, user.applicationId));
    expect(kept!.frozenMatch).toBeNull();

    await moveTo(user, "applied");
    expect(await open(user)).toMatchObject({ title: "Billing Engineer", description: ORIGINAL.trim() });
  });

  it("is taken afresh at Applied once the User has moved it back to Saved", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    clock.advance(1000);
    await moveTo(user, "applied");
    await fetchFinds(reworded());
    await moveTo(user, "saved");
    clock.advance(1000);

    await moveTo(user, "applied");

    expect(await open(user)).toMatchObject({ title: "Search Engineer", listingChangedAt: null });
  });

  it("doesn't count an edit that leaves the wording alone as a change", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    await moveTo(user, "applied");

    await fetchFinds(listing({ absolute_url: "https://boards.greenhouse.io/acme/jobs/1-moved" }));

    expect((await open(user)).listingChangedAt).toBeNull();
  });

  it("takes a description pasted after applying, until it's scored", async () => {
    await fetchFinds(listing({ content: "Short." }));
    const user = await userWithSaved();
    await moveTo(user, "applied");
    const paste = (description: string) =>
      request(app())
        .put(`/api/job-listings/${user.jobId}/description`)
        .set("Cookie", user.cookie)
        .send({ description });

    const pasted = await paste(ORIGINAL.trim()).expect(200);
    expect(pasted.body).toMatchObject({ description: ORIGINAL.trim(), descriptionPasted: true });
    anthropic.script(answer("Scored from the pasted text."));
    await score(user);
    expect(await open(user)).toMatchObject({
      match: { summary: "Scored from the pasted text." },
      descriptionPasted: false,
    });

    await paste(REWORDED.trim()).expect(409);
  });
});

describe("an Application's copy of its Match", () => {
  it("is kept as it was at Applied, while a Saved one's keeps updating", async () => {
    await fetchFinds(listing());
    const saver = await userWithSaved();
    const applied = await userWithSaved();
    for (const user of [saver, applied]) {
      anthropic.script(answer("First."));
      await score(user);
    }
    await moveTo(applied, "applied");
    const label = (await row(applied)).matchLabel;
    expect(label).not.toBe("unlikely");

    await rescored(saver, "Second.");
    await rescored(applied, "Second.");

    expect(await open(applied)).toMatchObject({ match: { label, summary: "First." } });
    expect((await row(applied)).matchLabel).toBe(label);
    expect(await open(saver)).toMatchObject({ match: { label: "unlikely", summary: "Second." } });
    expect((await row(saver)).matchLabel).toBe("unlikely");
  });

  it("is the first one made, when there was none at Applied, scored on the kept wording", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    await moveTo(user, "applied");
    expect((await open(user)).match).toBeNull();
    await fetchFinds(reworded());

    anthropic.script(answer("First."));
    const scored = await score(user);
    expect(scored.body).toMatchObject({ refusal: null, jobListing: { match: { summary: "First." } } });
    expect(JSON.stringify(anthropic.calls[0]!.params)).toContain("billing service");

    await rescored(user, "Second.");
    expect((await open(user)).match).toMatchObject({ summary: "First." });
  });

  it("isn't re-scored, marked or deleted when the User's Resumes change", async () => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    anthropic.script(answer("First."));
    await score(user);
    await moveTo(user, "applied");
    const kept = { match: { summary: "First.", outOfDate: false, warnings: [] } };
    const resume = (path: string, method: "put" | "delete") =>
      request(app())[method](`/api/resumes/${path}`).set("Cookie", user.cookie).expect(200);

    const [first] = await testDb.db.select().from(resumes).where(eq(resumes.userId, user.userId));
    const text = "Jane Doe. Shipped Rust to production at Acme since 2019. ".repeat(5);
    const second = await request(app())
      .post("/api/resumes/text")
      .set("Cookie", user.cookie)
      .send({ text })
      .expect(201);
    await resume(`${second.body.id}/primary`, "put");
    expect(await open(user)).toMatchObject(kept);
    const calls = anthropic.calls.length;
    expect((await score(user)).body).toMatchObject({ refusal: null, jobListing: kept });
    expect(anthropic.calls).toHaveLength(calls);

    await resume(first!.id, "delete");
    expect(await open(user)).toMatchObject(kept);
    await resume(second.body.id, "delete");
    expect(await open(user)).toMatchObject(kept);
  });
});

describe("a closed Job Listing with an Application", () => {
  it.each(["saved", "applied"])("stays at %s, marked as no longer listed", async (stage) => {
    await fetchFinds(listing());
    const user = await userWithSaved();
    if (stage !== "saved") await moveTo(user, stage);
    expect(await open(user)).toMatchObject({ closedAt: null });

    await fetchFinds();
    const closedAt = await fetchFinds();

    expect(await open(user)).toMatchObject({
      closedAt,
      description: ORIGINAL.trim(),
      applicationStage: stage,
      originalUrl: "https://boards.greenhouse.io/acme/jobs/1",
    });
    expect(await row(user)).toMatchObject({ stage, jobListing: { closedAt } });

    await fetchFinds(listing());
    expect(await open(user)).toMatchObject({ closedAt: null, applicationStage: stage });
  });
});

describe("a Demo Account's sample Applications", () => {
  it("keep their Matches after Applied", async () => {
    const cookie = await startDemo(app());
    const res = await request(app()).get("/api/applications").set("Cookie", cookie);
    const matched = (res.body.applications as ApplicationRow[]).find(
      (a) => a.stage === "applied" && a.matchLabel && a.matchLabel !== "unlikely",
    )!;

    await testDb.db.update(matches).set({ label: "unlikely" });

    const after = await request(app()).get("/api/applications").set("Cookie", cookie);
    expect((after.body.applications as ApplicationRow[]).find((a) => a.id === matched.id)).toEqual(matched);
  });
});
