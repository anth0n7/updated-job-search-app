import { applications, jobListings } from "@ardua/core/schema";
import { DEMO_ROW_LIMITS } from "@ardua/core";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type { ApplicationDetails, ApplicationRow, ApplicationsResponse, JobCard } from "@ardua/shared";
import { count, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET, testLogger, userIdFromCookie } from "./testing.ts";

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

async function card(cookie: string, title: string) {
  const res = await request(app()).get("/api/job-listings?tab=for-you").set("Cookie", cookie);
  return (res.body.jobListings as JobCard[]).find((c) => c.title === title)!;
}

async function save(cookie: string, jobListingId: string) {
  return request(app()).post("/api/applications").set("Cookie", cookie).send({ jobListingId });
}

describe("saving a Job Listing as an Application", () => {
  it("starts it at Saved, and the job card then shows its Stage", async () => {
    const cookie = await startDemo(app());
    // Not yet an Application in the sample data.
    const job = await card(cookie, "Junior Mobile Developer");
    expect(job.applicationStage).toBeNull();

    const res = await save(cookie, job.id);

    expect(res.status).toBe(201);
    const body = res.body as ApplicationDetails;
    expect(body).toMatchObject({ stage: "saved", jobListingId: job.id, resumeSentId: null });
    expect(body.timeline).toEqual([
      { kind: "stage", id: expect.any(String), stage: "saved", at: clock.now().toISOString() },
    ]);
    expect((await card(cookie, "Junior Mobile Developer")).applicationStage).toBe("saved");
    const details = await request(app()).get(`/api/job-listings/${job.id}`).set("Cookie", cookie);
    expect(details.body).toMatchObject({
      applicationId: body.id,
      applicationStage: "saved",
      handAdded: false,
    });
  });

  it("returns the existing Application when the Job Listing is already saved", async () => {
    const cookie = await startDemo(app());
    const job = await card(cookie, "Junior Mobile Developer");
    const first = await save(cookie, job.id);

    const again = await save(cookie, job.id);

    expect(again.status).toBe(200);
    expect(again.body.id).toBe(first.body.id);
    const rows = await testDb.db
      .select()
      .from(applications)
      .where(eq(applications.userId, await userIdFromCookie(testDb.db, cookie)));
    expect(rows.filter((r) => r.jobListingId === job.id)).toHaveLength(1);
  });
});

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (d: number) => new Date(clock.now().getTime() - d * DAY_MS).toISOString();

async function savedApplication(cookie: string, title = "Junior Mobile Developer") {
  const res = await save(cookie, (await card(cookie, title)).id);
  return res.body as ApplicationDetails;
}

function moveStage(cookie: string, id: string, body: { stage: string; at?: string }) {
  return request(app()).post(`/api/applications/${id}/stage-changes`).set("Cookie", cookie).send(body);
}

describe("Stage history", () => {
  it("moves through Stages in any order, reopening included, oldest first", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);
    clock.advance(1000);

    for (const stage of ["applied", "rejected", "interviewing"]) {
      const res = await moveStage(cookie, id, { stage });
      expect(res.status).toBe(201);
      clock.advance(1000);
    }

    const res = await request(app()).get(`/api/applications/${id}`).set("Cookie", cookie);
    const body = res.body as ApplicationDetails;
    expect(body.stage).toBe("interviewing");
    expect(body.timeline.map((e) => e.kind === "stage" && e.stage)).toEqual([
      "saved",
      "applied",
      "rejected",
      "interviewing",
    ]);
    expect((await card(cookie, "Junior Mobile Developer")).applicationStage).toBe("interviewing");
  });

  it("orders a backdated Stage change by its date, and the current Stage is the latest dated one", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);

    // Recorded now, but dated before the Saved Stage change: it isn't the current Stage.
    const res = await moveStage(cookie, id, { stage: "applied", at: daysAgo(3) });

    expect(res.status).toBe(201);
    const body = res.body as ApplicationDetails;
    expect(body.timeline.map((e) => e.kind === "stage" && e.stage)).toEqual(["applied", "saved"]);
    expect(body.stage).toBe("saved");
  });

  it("orders two Stage changes dated the same moment by when they were recorded", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);
    const at = clock.now().toISOString();

    await moveStage(cookie, id, { stage: "withdrawn", at });
    const res = await moveStage(cookie, id, { stage: "offer", at });

    expect((res.body as ApplicationDetails).stage).toBe("offer");
  });

  it("edits a Stage change's date and Stage, and recomputes the current Stage", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);
    clock.advance(1000);
    const applied = (await moveStage(cookie, id, { stage: "applied" })).body as ApplicationDetails;
    const appliedEntry = applied.timeline.at(-1)!;

    // Moving Applied back before Saved makes Saved current again.
    const res = await request(app())
      .patch(`/api/applications/${id}/stage-changes/${appliedEntry.id}`)
      .set("Cookie", cookie)
      .send({ at: daysAgo(2), stage: "interviewing" });

    expect(res.status).toBe(200);
    const body = res.body as ApplicationDetails;
    expect(body.timeline[0]).toEqual({
      kind: "stage",
      id: appliedEntry.id,
      stage: "interviewing",
      at: daysAgo(2),
    });
    expect(body.stage).toBe("saved");
  });

  it("refuses a Stage that doesn't exist", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);

    const res = await moveStage(cookie, id, { stage: "ghosted" });

    expect(res.status).toBe(400);
  });
});

describe("notes", () => {
  it("adds, edits and deletes dated notes, shown in one timeline with Stage changes", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);
    const url = `/api/applications/${id}/notes`;

    const added = await request(app())
      .post(url)
      .set("Cookie", cookie)
      .send({ body: "  Recruiter call Friday  " });
    expect(added.status).toBe(201);
    const note = (added.body as ApplicationDetails).timeline.find((e) => e.kind === "note")!;
    expect(note).toEqual({
      kind: "note",
      id: expect.any(String),
      body: "Recruiter call Friday",
      at: clock.now().toISOString(),
    });

    // Backdated before the Saved Stage change, it moves ahead of it in the timeline.
    const edited = await request(app())
      .patch(`${url}/${note.id}`)
      .set("Cookie", cookie)
      .send({ body: "Recruiter call moved to Monday", at: daysAgo(1) });
    expect(edited.status).toBe(200);
    expect((edited.body as ApplicationDetails).timeline.map((e) => e.kind)).toEqual(["note", "stage"]);
    expect((edited.body as ApplicationDetails).timeline[0]).toMatchObject({
      body: "Recruiter call moved to Monday",
    });

    const deleted = await request(app()).delete(`${url}/${note.id}`).set("Cookie", cookie);
    expect(deleted.status).toBe(200);
    expect((deleted.body as ApplicationDetails).timeline.map((e) => e.kind)).toEqual(["stage"]);
  });

  it("refuses an empty note or one over 2,000 characters", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);

    for (const body of ["   ", "x".repeat(2001)]) {
      const res = await request(app())
        .post(`/api/applications/${id}/notes`)
        .set("Cookie", cookie)
        .send({ body });
      expect(res.status).toBe(400);
    }
  });
});

describe("Resume sent", () => {
  it("records one of the viewer's Resumes, and clears it", async () => {
    const cookie = await startDemo(app());
    const application = await savedApplication(cookie);
    const resume = application.resumes[0]!;
    const url = `/api/applications/${application.id}`;

    const set = await request(app()).patch(url).set("Cookie", cookie).send({ resumeSentId: resume.id });
    expect(set.status).toBe(200);
    expect(set.body.resumeSentId).toBe(resume.id);

    const cleared = await request(app()).patch(url).set("Cookie", cookie).send({ resumeSentId: null });
    expect(cleared.body.resumeSentId).toBeNull();
  });

  it("refuses another account's Resume", async () => {
    const cookie = await startDemo(app());
    const theirResume = (await savedApplication(await startDemo(app()))).resumes[0]!;
    const { id } = await savedApplication(cookie);

    const res = await request(app())
      .patch(`/api/applications/${id}`)
      .set("Cookie", cookie)
      .send({ resumeSentId: theirResume.id });

    expect(res.status).toBe(400);
  });
});

function addElsewhere(cookie: string, body: Record<string, unknown>) {
  return request(app()).post("/api/applications/elsewhere").set("Cookie", cookie).send(body);
}

function listApplications(cookie: string) {
  return request(app()).get("/api/applications").set("Cookie", cookie);
}

describe("the Applications page", () => {
  it("lists every Application with its Job Listing, Match label and newest note", async () => {
    const cookie = await startDemo(app());

    const res = await listApplications(cookie);

    expect(res.status).toBe(200);
    const rows = (res.body as ApplicationsResponse).applications;
    expect(rows.length).toBeGreaterThanOrEqual(8);
    const brightline = rows.find((r) => r.jobListing.title === "Junior Software Engineer")!;
    expect(brightline).toMatchObject({
      stage: "applied",
      matchLabel: "strong",
      lastNote: "Referral from Jamie. Mention the budgeting app.",
      jobListing: { companyName: "Brightline Health", handAdded: false },
    });
    expect(rows.filter((r) => r.jobListing.handAdded)).toHaveLength(2);
  });
});

describe("Add a job you found elsewhere", () => {
  it("creates a hand-added Job Listing, private to its owner, and its Application at Saved", async () => {
    const cookie = await startDemo(app());
    const other = await startDemo(app());

    const res = await addElsewhere(cookie, {
      title: "Junior Developer",
      companyName: "Corner Bakery Software",
      locationText: "Columbus, OH",
      workMode: "on_site",
      description: "Help build our ordering app.",
    });

    expect(res.status).toBe(201);
    const created = res.body as ApplicationDetails;
    expect(created).toMatchObject({ stage: "saved", handAdded: true });
    const details = await request(app())
      .get(`/api/job-listings/${created.jobListingId}`)
      .set("Cookie", cookie);
    expect(details.body).toMatchObject({
      handAdded: true,
      applicationId: created.id,
      title: "Junior Developer",
      companyName: "Corner Bakery Software",
      match: null,
    });
    const theirs = await request(app()).get(`/api/job-listings/${created.jobListingId}`).set("Cookie", other);
    expect(theirs.status).toBe(404);
  });

  it("needs a title and a company", async () => {
    const cookie = await startDemo(app());

    const res = await addElsewhere(cookie, { title: "", companyName: "Corner Bakery Software" });

    expect(res.status).toBe(400);
  });
});

describe("deleting an Application", () => {
  it("keeps a fetched or sample Job Listing", async () => {
    const cookie = await startDemo(app());
    const { id, jobListingId } = await savedApplication(cookie);

    const res = await request(app()).delete(`/api/applications/${id}`).set("Cookie", cookie);

    expect(res.status).toBe(200);
    expect(res.body).toEqual({ deletedJobListing: false });
    expect((await request(app()).get(`/api/applications/${id}`).set("Cookie", cookie)).status).toBe(404);
    expect((await request(app()).get(`/api/job-listings/${jobListingId}`).set("Cookie", cookie)).status).toBe(
      200,
    );
  });

  it("deletes a hand-added Job Listing with it", async () => {
    const cookie = await startDemo(app());
    const created = (
      await addElsewhere(cookie, { title: "Junior Developer", companyName: "Corner Bakery Software" })
    ).body as ApplicationDetails;

    const res = await request(app()).delete(`/api/applications/${created.id}`).set("Cookie", cookie);

    expect(res.body).toEqual({ deletedJobListing: true });
    const [left] = await testDb.db
      .select({ n: count() })
      .from(jobListings)
      .where(eq(jobListings.id, created.jobListingId));
    expect(left!.n).toBe(0);
  });
});

describe("account separation", () => {
  // Replaces #16's stand-in, which edited rows directly because no editing endpoint existed.
  it("refuses one Demo Account's edits to another's Application, Stage changes and notes", async () => {
    const alice = await startDemo(app());
    const bob = await startDemo(app());
    const bobApp = (await listApplications(bob)).body.applications.find(
      (r: ApplicationRow) => r.jobListing.title === "Junior Software Engineer",
    ) as ApplicationRow;
    const before = (await request(app()).get(`/api/applications/${bobApp.id}`).set("Cookie", bob))
      .body as ApplicationDetails;
    const stageId = before.timeline.find((e) => e.kind === "stage")!.id;
    const noteId = before.timeline.find((e) => e.kind === "note")!.id;
    const url = `/api/applications/${bobApp.id}`;

    const attempts = {
      "read it": request(app()).get(url),
      "set Resume sent": request(app()).patch(url).send({ resumeSentId: null }),
      "delete it": request(app()).delete(url),
      "move its Stage": request(app()).post(`${url}/stage-changes`).send({ stage: "offer" }),
      "edit a Stage change": request(app())
        .patch(`${url}/stage-changes/${stageId}`)
        .send({ stage: "withdrawn" }),
      "add a note": request(app()).post(`${url}/notes`).send({ body: "Alice was here" }),
      "edit a note": request(app()).patch(`${url}/notes/${noteId}`).send({ body: "Alice was here" }),
      "delete a note": request(app()).delete(`${url}/notes/${noteId}`),
    };
    for (const [attempt, req] of Object.entries(attempts)) {
      const res = await req.set("Cookie", alice);
      expect(res.status, attempt).toBe(404);
    }

    const after = await request(app()).get(url).set("Cookie", bob);
    expect(after.body).toEqual(before);
    const aliceRows = (await listApplications(alice)).body.applications as ApplicationRow[];
    expect(aliceRows.map((r) => r.id)).not.toContain(bobApp.id);
  });

  it("refuses saving a Job Listing the account may not see", async () => {
    const alice = await startDemo(app());
    const bob = await startDemo(app());
    const bobsOwn = (
      await addElsewhere(bob, { title: "Junior Developer", companyName: "Corner Bakery Software" })
    ).body as ApplicationDetails;

    const res = await save(alice, bobsOwn.jobListingId);

    expect(res.status).toBe(404);
  });
});

describe("demo limits", () => {
  it("caps a Demo Account's notes per Application, and refuses the next one without saving it", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);
    const url = `/api/applications/${id}/notes`;
    for (let i = 0; i < DEMO_ROW_LIMITS.notesPerApplication; i++) {
      expect(
        (
          await request(app())
            .post(url)
            .set("Cookie", cookie)
            .send({ body: `Note ${i}` })
        ).status,
      ).toBe(201);
    }

    const res = await request(app()).post(url).set("Cookie", cookie).send({ body: "One too many" });

    expect(res.status).toBe(422);
    expect(res.body.code).toBe("demo_limit");
    const after = (await request(app()).get(`/api/applications/${id}`).set("Cookie", cookie))
      .body as ApplicationDetails;
    expect(after.timeline.filter((e) => e.kind === "note")).toHaveLength(DEMO_ROW_LIMITS.notesPerApplication);
  });

  it("caps a Demo Account's Stage changes per Application", async () => {
    const cookie = await startDemo(app());
    const { id } = await savedApplication(cookie);
    // Saving recorded the first one.
    for (let i = 1; i < DEMO_ROW_LIMITS.stageChangesPerApplication; i++) {
      expect((await moveStage(cookie, id, { stage: i % 2 ? "applied" : "saved" })).status).toBe(201);
    }

    expect((await moveStage(cookie, id, { stage: "offer" })).status).toBe(422);
  });

  it("caps a Demo Account's hand-added Job Listings", async () => {
    const cookie = await startDemo(app());
    const job = { title: "Junior Developer", companyName: "Corner Bakery Software" };
    // The sample data already has 2.
    for (let i = 2; i < DEMO_ROW_LIMITS.handAddedJobListings; i++) {
      expect((await addElsewhere(cookie, job)).status).toBe(201);
    }

    expect((await addElsewhere(cookie, job)).status).toBe(422);
  });

  it("doesn't cap a real User's notes at the demo limit", async () => {
    const real = await createUserWithSession(testDb.db, clock);
    const cookie = sessionCookieFor(real.sessionToken);
    const { id } = (
      await addElsewhere(cookie, { title: "Junior Developer", companyName: "Corner Bakery Software" })
    ).body as ApplicationDetails;
    const url = `/api/applications/${id}/notes`;
    for (let i = 0; i <= DEMO_ROW_LIMITS.notesPerApplication; i++) {
      expect(
        (
          await request(app())
            .post(url)
            .set("Cookie", cookie)
            .send({ body: `Note ${i}` })
        ).status,
      ).toBe(201);
    }
  });
});

describe("bad requests", () => {
  it("refuses a Stage change dated in the future, which would pin the current Stage", async () => {
    const cookie = await startDemo(app());
    const { id, timeline } = await savedApplication(cookie);
    const tomorrow = daysAgo(-1);

    expect((await moveStage(cookie, id, { stage: "offer", at: tomorrow })).status).toBe(400);
    const edit = await request(app())
      .patch(`/api/applications/${id}/stage-changes/${timeline[0]!.id}`)
      .set("Cookie", cookie)
      .send({ at: tomorrow });
    expect(edit.status).toBe(400);
  });

  it("answers malformed JSON with a JSON 400", async () => {
    const cookie = await startDemo(app());

    const res = await request(app())
      .post("/api/applications")
      .set("Cookie", cookie)
      .set("Content-Type", "application/json")
      .send("{not json");

    expect(res.status).toBe(400);
    expect(res.body).toEqual({ error: "Invalid request" });
  });
});
