import { jobListings, matches } from "@ardua/core/schema";
import {
  createFakeAnthropic,
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type {
  ApplicationsResponse,
  HiddenCompany,
  HiddenResponse,
  JobDetails,
  JobListingsResponse,
  ScoreResponse,
} from "@ardua/shared";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { freshClientAddress, startDemo, TEST_AUTH_SECRET, testLogger, userIdFromCookie } from "./testing.ts";

let testDb: TestDatabase;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());
const anthropic = createFakeAnthropic();

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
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

const call = (method: "get" | "put" | "post" | "delete", cookie: string, path: string, body?: object) =>
  request(app())[method](path).set("Cookie", cookie).set("X-Real-IP", freshClientAddress()).send(body);

const hide = (cookie: string, id: string) => call("put", cookie, `/api/job-listings/${id}/hidden`);
const unhide = (cookie: string, id: string) => call("delete", cookie, `/api/job-listings/${id}/hidden`);
const hideCompany = async (cookie: string, jobListingId: string) =>
  (await call("post", cookie, "/api/hidden-companies", { jobListingId }).expect(201)).body as HiddenCompany;
const unhideCompany = (cookie: string, id: string) => call("delete", cookie, `/api/hidden-companies/${id}`);
const hidden = async (cookie: string) =>
  (await call("get", cookie, "/api/hidden").expect(200)).body as HiddenResponse;
const feed = async (cookie: string, tab = "for-you") =>
  (await call("get", cookie, `/api/job-listings?tab=${tab}`).expect(200)).body as JobListingsResponse;
const ids = async (cookie: string) => (await feed(cookie)).jobListings.map((j) => j.id);
const open = async (cookie: string, id: string) =>
  (await call("get", cookie, `/api/job-listings/${id}`).expect(200)).body as JobDetails;

// A fetched Job Listing, in the For you tab of each Demo Account given.
async function listing(companyName: string, cookies: string[], title = "Developer"): Promise<string> {
  const [row] = await testDb.db
    .insert(jobListings)
    .values({ title, companyName, description: "A job. ".repeat(50), postedAt: clock.now() })
    .returning({ id: jobListings.id });
  for (const cookie of cookies) {
    const userId = await userIdFromCookie(testDb.db, cookie);
    const [copied] = await testDb.db
      .select()
      .from(matches)
      .where(and(eq(matches.userId, userId), eq(matches.hasConflict, false)))
      .limit(1);
    await testDb.db.insert(matches).values({ ...copied!, id: undefined, jobListingId: row!.id });
  }
  return row!.id;
}

describe("hiding a Job Listing", () => {
  it("takes it out of every tab and its count, and undo brings it back with its Match", async () => {
    const cookie = await startDemo(app());
    const id = await listing("Solo Works", [cookie]);
    const before = await feed(cookie);
    const { match } = await open(cookie, id);

    expect((await hide(cookie, id)).status).toBe(200);

    const after = await feed(cookie);
    expect(after.jobListings.map((j) => j.id)).not.toContain(id);
    expect(after.counts["for-you"]).toBe(before.counts["for-you"] - 1);
    expect(after.counts.new).toBe(before.counts.new - 1);
    expect((await feed(cookie, "new")).jobListings.map((j) => j.id)).not.toContain(id);
    expect(await open(cookie, id)).toMatchObject({ hiddenBy: "job_listing", match });

    expect((await unhide(cookie, id)).status).toBe(200);

    expect(await feed(cookie)).toEqual(before);
    expect(await open(cookie, id)).toMatchObject({ hiddenBy: null, match });
  });

  it("lists what's hidden, newest first, and hiding twice changes nothing", async () => {
    const cookie = await startDemo(app());
    const first = await listing("First Co", [cookie], "First");
    const second = await listing("Second Co", [cookie], "Second");
    await hide(cookie, first);
    clock.advance(1000);
    await hide(cookie, second);
    clock.advance(1000);
    expect((await hide(cookie, first)).status).toBe(200);

    expect(await hidden(cookie)).toEqual({
      jobListings: [
        { id: second, title: "Second", companyName: "Second Co" },
        { id: first, title: "First", companyName: "First Co" },
      ],
      companies: [],
    });
  });

  it("keeps its Application on the Applications page", async () => {
    const cookie = await startDemo(app());
    const id = await listing("Kept Co", [cookie]);
    await call("post", cookie, "/api/applications", { jobListingId: id }).expect(201);

    await hide(cookie, id);

    const { applications } = (await call("get", cookie, "/api/applications")).body as ApplicationsResponse;
    expect(applications.map((a) => a.jobListing.id)).toContain(id);
  });

  it("refuses one the viewer can't see, one that isn't hidden, and a signed-out visitor", async () => {
    const cookie = await startDemo(app());
    const id = await listing("Refused Co", [cookie]);
    const { userId } = await createUserWithSession(testDb.db, clock);
    const [own] = await testDb.db
      .insert(jobListings)
      .values({ kind: "hand_added", ownerUserId: userId, title: "Private", companyName: "Private Co" })
      .returning({ id: jobListings.id });

    expect((await hide(cookie, own!.id)).status).toBe(404);
    expect((await hide(cookie, "nonsense")).status).toBe(404);
    expect((await unhide(cookie, id)).status).toBe(404);
    expect((await unhide(cookie, "nonsense")).status).toBe(404);
    const company = await call("post", cookie, "/api/hidden-companies", { jobListingId: own!.id });
    expect(company.status).toBe(404);
    expect((await unhideCompany(cookie, "nonsense")).status).toBe(404);
    expect((await hide("", id)).status).toBe(401);
    expect((await request(app()).get("/api/hidden")).status).toBe(401);
  });
});

describe("hiding a company", () => {
  it("hides every Job Listing whose company name is the same but for case, punctuation, accents, and suffix", async () => {
    const cookie = await startDemo(app());
    const same = [];
    for (const name of [
      "Café Robotics, Inc.",
      "CAFE ROBOTICS",
      "Cafe  Robotics L.L.C.",
      " Cafe-Robotics Co. Ltd",
    ]) {
      same.push(await listing(name, [cookie]));
    }
    const others = [];
    for (const name of ["Cafe Robotics Labs", "Cafe", "日本ロボット", "日本", "Inc."]) {
      others.push(await listing(name, [cookie]));
    }

    const company = await hideCompany(cookie, same[0]!);

    expect(company.companyName).toBe("Café Robotics, Inc.");
    expect((await hidden(cookie)).companies).toEqual([company]);
    const shown = await ids(cookie);
    for (const id of same) expect(shown).not.toContain(id);
    for (const id of others) expect(shown).toContain(id);
    expect((await open(cookie, same[1]!)).hiddenBy).toBe("company");

    // Hiding it again by another spelling is still one hidden company.
    expect((await hideCompany(cookie, same[1]!)).id).toBe(company.id);
    expect((await hidden(cookie)).companies).toHaveLength(1);

    expect((await unhideCompany(cookie, company.id)).status).toBe(200);
    const back = await ids(cookie);
    for (const id of same) expect(back).toContain(id);
  });

  it("hides Job Listings from it that arrive later", async () => {
    const cookie = await startDemo(app());
    await hideCompany(cookie, await listing("Later Corp", [cookie]));

    const later = await listing("Later", [cookie]);

    expect(await ids(cookie)).not.toContain(later);
  });

  it("leaves a Job Listing hidden on its own hidden when the company comes back", async () => {
    const cookie = await startDemo(app());
    const id = await listing("Both Ways", [cookie]);
    await hide(cookie, id);
    const company = await hideCompany(cookie, id);
    await unhideCompany(cookie, company.id);

    expect(await ids(cookie)).not.toContain(id);
  });
});

describe("scoring what's hidden", () => {
  it("doesn't score a hidden Job Listing or one from a hidden company, until it's undone", async () => {
    const cookie = await startDemo(app());
    const one = await listing("Unscored One", []);
    const two = await listing("Unscored Two", []);
    await hide(cookie, one);
    const company = await hideCompany(cookie, two);

    for (const id of [one, two]) {
      expect((await open(cookie, id)).unscored).toEqual({ reason: "hidden", detail: null });
      const scored = (await call("post", cookie, `/api/job-listings/${id}/score`).expect(200)).body;
      expect((scored as ScoreResponse).jobListing.match).toBeNull();
    }
    expect(anthropic.calls).toHaveLength(0);

    await unhide(cookie, one);
    await unhideCompany(cookie, company.id);
    for (const id of [one, two]) expect((await open(cookie, id)).unscored?.reason).toBe("ready");
  });
});

describe("account separation", () => {
  it("hides only for the account that hid it, and only that account can see or undo it", async () => {
    const alice = await startDemo(app());
    const bob = await startDemo(app());
    const id = await listing("Shared Co", [alice, bob]);
    const company = await hideCompany(alice, await listing("Shared Company Co", [alice, bob]));
    await hide(alice, id);

    const bobIds = await ids(bob);
    expect(bobIds).toContain(id);
    expect((await feed(bob)).jobListings.map((j) => j.companyName)).toContain("Shared Company Co");
    expect(await hidden(bob)).toEqual({ jobListings: [], companies: [] });
    expect((await unhide(bob, id)).status).toBe(404);
    expect((await unhideCompany(bob, company.id)).status).toBe(404);

    expect(await ids(alice)).not.toContain(id);
    expect((await hidden(alice)).companies).toEqual([company]);
  });

  it("clears a Demo Account's own hidden list on Reset demo", async () => {
    const alice = await startDemo(app());
    const bob = await startDemo(app());
    const id = await listing("Reset Co", [alice, bob]);
    for (const cookie of [alice, bob]) {
      await hide(cookie, id);
      await hideCompany(cookie, id);
    }

    await call("post", alice, "/api/demo/reset").expect(200);

    expect(await hidden(alice)).toEqual({ jobListings: [], companies: [] });
    expect((await hidden(bob)).jobListings).toHaveLength(1);
  });
});
