import { fileDeletions, jobListings, matches, resumes, skills } from "@ardua/core/schema";
import {
  createFakeAnthropic,
  createFakeClock,
  createFakeResumeFiles,
  createTestDatabase,
  createUserWithSession,
  readFixture,
  type FakeAnthropic,
  type FakeResumeFiles,
  type ScriptedReply,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import type {
  JobDetails,
  Profile,
  ProfileChangesResponse,
  Resume,
  ResumesResponse,
  ScoreResponse,
} from "@ardua/shared";
import { aiUsage } from "@ardua/core/schema";
import { and, eq } from "drizzle-orm";
import request from "supertest";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET, testLogger } from "./testing.ts";

let testDb: TestDatabase;
let anthropic: FakeAnthropic;
let files: FakeResumeFiles;
// Better Auth checks session expiry against the real time, so the fake clock starts now.
const clock = createFakeClock(new Date());

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});
// The app-wide AI limit covers every account, so each test starts with an empty ledger.
beforeEach(async () => {
  await testDb.db.delete(aiUsage);
  await testDb.db.delete(fileDeletions);
  clock.set(new Date());
  anthropic = createFakeAnthropic();
  files = createFakeResumeFiles();
});

const app = () =>
  createApp({
    db: testDb.db,
    clock,
    authSecret: TEST_AUTH_SECRET,
    demoSeed: FICTIONAL_DEMO_SEED,
    anthropic: anthropic.clients,
    resumeFiles: files,
    logger: testLogger,
  });
const send = (method: "get" | "post" | "put" | "delete", path: string, cookie: string, body?: object) => {
  const req = request(app())[method](`/api${path}`).set("Cookie", cookie);
  return body ? req.send(body) : req;
};

const TEXT = `Maria Delgado
Registered Nurse, Dayton General Hospital, March 2021 to present
Medical Assistant, Riverside Clinic, 2018 to February 2021
Cared for patients on a 30-bed surgical ward. BLS certified, 2024. Wound care. Triage.
B.S. Nursing, Wright State University, 2020`;
const PROFILE = {
  homeCity: "Dayton",
  homeState: "OH",
  targetTitles: ["Registered Nurse"],
  level: "mid",
  workModes: ["on_site"],
  acceptablePlaces: ["Dayton, OH"],
};

// A User through setup by hand, without a Resume.
async function newUser(profile = {}) {
  const { userId, sessionToken } = await createUserWithSession(testDb.db, clock, { name: "Maria Delgado" });
  const cookie = sessionCookieFor(sessionToken);
  await send("post", "/profile", cookie, { ...PROFILE, ...profile }).expect(201);
  return { userId, cookie };
}

async function paste(cookie: string, text = TEXT): Promise<Resume> {
  clock.advance(1000);
  return (await send("post", "/resumes/text", cookie, { text }).expect(201)).body as Resume;
}
const upload = (cookie: string, bytes = readFixture("nurse.pdf")) =>
  send("post", "/resumes/file", cookie)
    .set("Content-Type", "application/octet-stream")
    .set("X-File-Name", "nurse.pdf")
    .send(bytes);
const list = async (cookie: string) =>
  ((await send("get", "/resumes", cookie).expect(200)).body as ResumesResponse).resumes;
const primaryOf = async (cookie: string) => (await list(cookie)).filter((r) => r.isPrimary).map((r) => r.id);
const makePrimary = (cookie: string, id: string) => send("put", `/resumes/${id}/primary`, cookie);
const remove = (cookie: string, id: string, newPrimary?: string) =>
  send("delete", `/resumes/${id}${newPrimary ? `?newPrimary=${newPrimary}` : ""}`, cookie);

async function fetched(): Promise<string> {
  const [row] = await testDb.db
    .insert(jobListings)
    .values({
      title: "Ward Nurse",
      companyName: "Miami Valley Health",
      locationText: "Dayton, OH",
      workMode: "on_site",
      description: `Our surgical ward needs a nurse. Must have: BLS certification. ${"On site in Dayton. ".repeat(20)}`,
      postedAt: clock.now(),
    })
    .returning({ id: jobListings.id });
  return row!.id;
}
const checklist = (evidenceQuote = "BLS certified"): ScriptedReply => ({
  answer: {
    work: "target",
    location: "ok",
    locationQuote: "",
    contradictory: false,
    requirements: [
      {
        listingQuote: "BLS certification",
        kind: "credential",
        mustHave: true,
        yearsRequired: null,
        pastJobs: [],
        evidenceQuote,
        verdict: evidenceQuote ? "met" : "unknown",
      },
    ],
    summary: "A summary.",
  },
});
const score = async (cookie: string, id: string) =>
  (await send("post", `/job-listings/${id}/score`, cookie).expect(200)).body as ScoreResponse;
const open = async (cookie: string, id: string) =>
  (await send("get", `/job-listings/${id}`, cookie).expect(200)).body as JobDetails;
const feedCards = async (cookie: string) =>
  (await send("get", "/job-listings?tab=for-you", cookie).expect(200)).body.jobListings as {
    id: string;
    match: { warnings: string[] };
  }[];
const DELETED = "From a Resume you deleted";

// A User with a Primary Resume and a Match judged from it.
async function matchedUser() {
  const user = await newUser();
  const resume = await paste(user.cookie);
  const job = await fetched();
  anthropic.script(checklist());
  expect((await score(user.cookie, job)).jobListing.match).toMatchObject({
    isLoose: false,
    outOfDate: false,
  });
  return { ...user, resume, job };
}

describe("keeping several Resumes", () => {
  it("holds at most 10", async () => {
    const { cookie } = await newUser();
    for (let i = 0; i < 9; i++) await paste(cookie);
    // Two at once can't both be the tenth.
    const both = await Promise.all([upload(cookie), upload(cookie)]);
    expect(both.map((r) => r.status).sort()).toEqual([201, 422]);
    const refused = await send("post", "/resumes/text", cookie, { text: TEXT });
    expect(refused.status).toBe(422);
    expect(refused.body.error).toContain("10 Resumes");
    expect(await list(cookie)).toHaveLength(10);
    expect(files.stored.size).toBe(1);
    // Refused before the file is read, which can take seconds.
    const unread = await upload(cookie, Buffer.from("MZ an app"));
    expect(unread.status).toBe(422);
    expect(unread.body.error).toContain("10 Resumes");

    await remove(cookie, (await list(cookie)).find((r) => !r.isPrimary)!.id).expect(200);
    await paste(cookie);
  });

  it("switches the Primary Resume, and never another account's", async () => {
    const { cookie } = await newUser();
    const first = await paste(cookie);
    const second = await paste(cookie);

    const res = await makePrimary(cookie, second.id);

    expect(res.status).toBe(200);
    expect(await primaryOf(cookie)).toEqual([second.id]);
    const other = await newUser();
    const theirs = await paste(other.cookie);
    expect((await makePrimary(cookie, theirs.id)).status).toBe(404);
    expect((await remove(cookie, theirs.id)).status).toBe(404);
    expect((await remove(cookie, second.id, theirs.id)).status).toBe(409);
    expect((await send("get", `/resumes/${theirs.id}/profile-changes`, cookie)).status).toBe(404);
    expect((await send("post", `/resumes/${theirs.id}/profile-changes`, cookie, { accept: [] })).status).toBe(
      404,
    );
    expect((await makePrimary(cookie, "nope")).status).toBe(404);
    expect(await primaryOf(cookie)).toEqual([second.id]);
    expect(await primaryOf(other.cookie)).toEqual([theirs.id]);
    expect(first.isPrimary).toBe(true);
  });

  it("isn't for Demo Accounts", async () => {
    const demo = await startDemo(app());
    const [sample] = await list(demo);
    expect((await makePrimary(demo, sample!.id)).status).toBe(403);
    expect((await remove(demo, sample!.id)).status).toBe(403);
    expect((await send("post", `/resumes/${sample!.id}/profile-changes`, demo, { accept: [] })).status).toBe(
      403,
    );
    expect(await list(demo)).toEqual([sample]);
  });
});

describe("re-scoring after a new Primary Resume", () => {
  it("keeps each Match until its Job Listing is opened, then scores it from the new one", async () => {
    const { cookie, resume, job } = await matchedUser();
    const second = await paste(cookie, TEXT.replace("30-bed surgical ward", "12-bed burns unit"));
    expect((await open(cookie, job)).match!.outOfDate).toBe(false);

    await makePrimary(cookie, second.id).expect(200);

    expect((await open(cookie, job)).match!.outOfDate).toBe(true);
    expect((await feedCards(cookie)).map((c) => c.id)).toContain(job);
    anthropic.script(checklist());
    const again = await score(cookie, job);
    expect(again).toMatchObject({ refusal: null, jobListing: { match: { outOfDate: false } } });
    expect(JSON.stringify(anthropic.calls[1]!.params)).toContain("12-bed burns unit");
    await score(cookie, job);
    expect(anthropic.calls).toHaveLength(2);

    // Choosing the one it already is changes nothing.
    await makePrimary(cookie, second.id).expect(200);
    expect((await open(cookie, job)).match!.outOfDate).toBe(false);
    expect(resume.isPrimary).toBe(true);
  });

  it("makes Loose Matches full ones once there's a first Resume", async () => {
    const { cookie } = await newUser();
    const job = await fetched();
    anthropic.script(checklist(""));
    expect((await score(cookie, job)).jobListing.match!.isLoose).toBe(true);

    await paste(cookie);

    expect((await open(cookie, job)).match!.outOfDate).toBe(true);
    anthropic.script(checklist());
    expect((await score(cookie, job)).jobListing.match).toMatchObject({ isLoose: false, outOfDate: false });
  });

  it("keeps the old Match when the AI can't score it again", async () => {
    const { cookie, job } = await matchedUser();
    await makePrimary(cookie, (await paste(cookie)).id).expect(200);
    anthropic.script({ status: 402 });
    expect(await score(cookie, job)).toMatchObject({
      refusal: "paused",
      jobListing: { match: { outOfDate: true } },
    });
  });

  it("saves no Match from a Resume that stopped being Primary meanwhile", async () => {
    const { cookie, resume } = await matchedUser();
    const job = await fetched();
    let finish!: (r: ScriptedReply) => void;
    anthropic.script(new Promise<ScriptedReply>((resolve) => (finish = resolve)));
    const scoring = score(cookie, job);
    await expect.poll(() => anthropic.calls.length).toBe(2);
    const second = await paste(cookie);
    await remove(cookie, resume.id, second.id).expect(200);
    finish(checklist());

    expect(await scoring).toMatchObject({ refusal: "in_progress", jobListing: { match: null } });
  });
});

describe("deleting a Resume", () => {
  it("that's Primary needs a new one chosen, and marks its Matches until they're re-scored", async () => {
    const { cookie, resume, job } = await matchedUser();
    const second = await paste(cookie);

    const refused = await remove(cookie, resume.id);
    expect(refused.status).toBe(409);
    expect((await remove(cookie, resume.id, resume.id)).status).toBe(409);
    expect(await list(cookie)).toHaveLength(2);

    const res = await remove(cookie, resume.id, second.id);

    expect(res.status).toBe(200);
    expect((res.body as ResumesResponse).resumes).toMatchObject([{ id: second.id, isPrimary: true }]);
    expect((await open(cookie, job)).match).toMatchObject({ warnings: [DELETED], outOfDate: true });
    const card = (await feedCards(cookie)).find((c) => c.id === job);
    expect(card!.match.warnings).toEqual([DELETED]);

    anthropic.script(checklist());
    expect((await score(cookie, job)).jobListing.match).toMatchObject({ warnings: [], outOfDate: false });
  });

  it("that's the only one deletes its Matches, and Loose Matches follow", async () => {
    const { userId, cookie, resume, job } = await matchedUser();

    const res = await remove(cookie, resume.id);

    expect((res.body as ResumesResponse).resumes).toEqual([]);
    expect(await testDb.db.select().from(matches).where(eq(matches.userId, userId))).toEqual([]);
    expect(await open(cookie, job)).toMatchObject({ match: null, unscored: { reason: "ready" } });
    anthropic.script(checklist(""));
    expect((await score(cookie, job)).jobListing.match).toMatchObject({ isLoose: true, label: "possible" });
  });

  it("that isn't Primary leaves the Primary Resume's Matches alone", async () => {
    const { cookie, resume, job } = await matchedUser();
    const spare = await paste(cookie);
    await remove(cookie, spare.id).expect(200);
    expect(await primaryOf(cookie)).toEqual([resume.id]);
    expect((await open(cookie, job)).match).toMatchObject({ warnings: [], outOfDate: false });
  });

  it("that was Primary before marks the Matches still from it", async () => {
    const { cookie, resume, job } = await matchedUser();
    await makePrimary(cookie, (await paste(cookie)).id).expect(200);
    await remove(cookie, resume.id).expect(200);
    expect((await open(cookie, job)).match).toMatchObject({ warnings: [DELETED], outOfDate: true });
  });

  it("keeps the Profile's facts, without their Resume, and the Application it was sent with", async () => {
    const { userId, sessionToken } = await createUserWithSession(testDb.db, clock);
    const cookie = sessionCookieFor(sessionToken);
    const { id } = await paste(cookie);
    const skill = { name: "Wound care", quote: "Wound care" };
    await send("post", "/profile", cookie, { ...PROFILE, resumeId: id, skills: [skill] }).expect(201);
    const job = await fetched();
    const made = await send("post", "/applications", cookie, { jobListingId: job }).expect(201);
    await request(app())
      .patch(`/api/applications/${made.body.id}`)
      .set("Cookie", cookie)
      .send({ resumeSentId: id })
      .expect(200);

    await remove(cookie, id).expect(200);

    const [row] = await testDb.db.select().from(skills).where(eq(skills.userId, userId));
    expect(row).toMatchObject({ name: "Wound care", resumeId: null });
    const application = await send("get", `/applications/${made.body.id}`, cookie);
    expect(application.body).toMatchObject({ resumeSentId: null, resumes: [] });
  });

  it("deletes its file, or queues it to try again", async () => {
    const { cookie } = await newUser();
    const first = (await upload(cookie).expect(201)).body as Resume;
    const second = (await upload(cookie).expect(201)).body as Resume;
    expect(files.stored.size).toBe(2);

    await remove(cookie, second.id).expect(200);
    expect(files.stored.size).toBe(1);
    expect(await testDb.db.select().from(fileDeletions)).toEqual([]);

    const [kept] = [...files.stored.keys()];
    files.failDeletes(true);
    await remove(cookie, first.id).expect(200);
    expect(await list(cookie)).toEqual([]);
    expect(await testDb.db.select().from(fileDeletions)).toMatchObject([{ path: kept }]);
  });
});

describe("updating the Profile from a later Resume", () => {
  const reading = (over = {}): ScriptedReply => ({
    answer: {
      homeCity: "Dayton",
      homeState: "OH",
      targetTitles: ["Head Nurse"],
      level: "senior",
      experience: [
        {
          quote: "Registered Nurse, Dayton General Hospital, March 2021 to present",
          title: "Registered Nurse",
          organization: "Dayton General Hospital",
          field: "Nursing",
          kind: "professional",
          startDate: "2021-03",
          endDate: "",
          partTime: false,
        },
        {
          quote: "Medical Assistant, Riverside Clinic, 2018 to February 2021",
          title: "Medical Assistant",
          organization: "Riverside Clinic",
          field: "Medical assisting",
          kind: "professional",
          startDate: "2018",
          endDate: "2021-02",
          partTime: false,
        },
      ],
      education: [],
      certifications: [{ quote: "BLS certified, 2024", name: "BLS", issuer: "", earnedDate: "2024" }],
      skills: [
        { quote: "Wound care", name: "wound care" },
        { quote: "Triage", name: "Triage" },
      ],
      projects: [],
      ...over,
    },
  });
  const OLD_PROFILE = {
    skills: [{ name: "Wound care" }, { name: "Phlebotomy" }],
    experience: [
      {
        title: "Medical assistant",
        organization: "Riverside Clinic",
        field: "Patient care",
        kind: "professional",
        startDate: "2018-06",
        endDate: "2020",
      },
    ],
    certifications: [{ name: "BLS", issuer: "Red Cross" }],
  };
  const changesOf = async (cookie: string, id: string) =>
    (await send("get", `/resumes/${id}/profile-changes`, cookie).expect(200)).body as ProfileChangesResponse;
  const apply = (cookie: string, id: string, accept: string[]) =>
    send("post", `/resumes/${id}/profile-changes`, cookie, { accept });

  async function readResume(profile: object = OLD_PROFILE, read = reading()) {
    const user = await newUser(profile);
    const resume = await paste(user.cookie);
    anthropic.script(read);
    await send("post", `/resumes/${resume.id}/parse`, user.cookie).expect(200);
    return { ...user, resume };
  }

  it("lists what it would add and change, and leaves out what the Profile has", async () => {
    const { cookie, resume } = await readResume();
    const { changes } = await changesOf(cookie, resume.id);
    expect(changes.map((c) => [c.type, c.kind, c.entry.title ?? c.entry.name])).toEqual([
      ["add", "experience", "Registered Nurse"],
      ["change", "experience", "Medical assistant"],
      ["change", "certifications", "BLS"],
      ["add", "skills", "Triage"],
    ]);
    // The Profile's finer start date stays; only what the Resume says differently changes.
    expect(changes[1]).toMatchObject({
      quote: "Medical Assistant, Riverside Clinic, 2018 to February 2021",
      current: { startDate: "2018-06", endDate: "2020", field: "Patient care" },
      entry: { startDate: "2018-06", endDate: "2021-02", field: "Patient care" },
    });
    expect(changes[2]!.entry).toMatchObject({ issuer: "Red Cross", earnedDate: "2024" });
  });

  it("applies only what was ticked, removes nothing, and leaves preferences alone", async () => {
    const { userId, cookie, resume } = await readResume();
    const before = (await send("get", "/profile", cookie)).body.profile as Profile;
    const { changes } = await changesOf(cookie, resume.id);
    const accept = changes.filter((c) => c.kind !== "certifications").map((c) => c.id);

    const res = await apply(cookie, resume.id, accept).expect(200);

    const profile = res.body as Profile;
    expect(profile.preferences).toEqual(before.preferences);
    expect(profile.skills.map((s) => [s.name, s.quote])).toEqual([
      ["Phlebotomy", null],
      ["Triage", "Triage"],
      ["Wound care", null],
    ]);
    expect(profile.experience.map((e) => [e.title, e.startDate, e.endDate, e.field])).toEqual([
      ["Registered Nurse", "2021-03", null, "Nursing"],
      ["Medical assistant", "2018-06", "2021-02", "Patient care"],
    ]);
    expect(profile.experience[1]!.id).toBe(before.experience[0]!.id);
    expect(profile.certifications[0]!.earnedDate).toBeNull();
    const [added] = await testDb.db
      .select()
      .from(skills)
      .where(and(eq(skills.userId, userId), eq(skills.name, "Triage")));
    expect(added!.resumeId).toBe(resume.id);
  });

  it("is used once, and says when", async () => {
    const { cookie, resume } = await readResume();
    expect((await list(cookie))[0]!.profileUpdatedAt).toBeNull();
    const { changes } = await changesOf(cookie, resume.id);
    clock.advance(60_000);
    await apply(cookie, resume.id, [changes[0]!.id]).expect(200);
    expect((await list(cookie))[0]!.profileUpdatedAt).toBe(clock.now().toISOString());

    expect((await apply(cookie, resume.id, [changes[1]!.id])).status).toBe(409);
    expect((await send("get", `/resumes/${resume.id}/profile-changes`, cookie)).status).toBe(409);
    expect(((await send("get", "/profile", cookie)).body.profile as Profile).experience).toHaveLength(2);
  });

  it("costs no second AI call when closed early and opened again", async () => {
    const { cookie, resume } = await readResume();
    const first = await changesOf(cookie, resume.id);
    await send("post", `/resumes/${resume.id}/parse`, cookie).expect(200);
    expect(await changesOf(cookie, resume.id)).toEqual(first);
    await apply(cookie, resume.id, []).expect(200);
    expect(anthropic.calls).toHaveLength(1);
  });

  it("needs the AI to have read the Resume, and tries again only if that failed", async () => {
    const { cookie } = await newUser();
    const { id } = await paste(cookie);
    expect((await send("get", `/resumes/${id}/profile-changes`, cookie)).status).toBe(409);
    anthropic.script({ stopReason: "max_tokens" });
    expect((await send("post", `/resumes/${id}/parse`, cookie)).body).toEqual({
      parse: null,
      refusal: "failed",
    });
    expect((await apply(cookie, id, [])).status).toBe(409);
    anthropic.script(reading());
    expect((await send("post", `/resumes/${id}/parse`, cookie)).body.refusal).toBeNull();
    await send("post", `/resumes/${id}/parse`, cookie).expect(200);
    expect(anthropic.calls).toHaveLength(2);
    expect((await changesOf(cookie, id)).changes.length).toBeGreaterThan(0);
    const [row] = await testDb.db.select().from(resumes).where(eq(resumes.id, id));
    expect(row!.parseStatus).toBe("parsed");
  });

  it("takes a second stint at the same job as a new entry, and never blanks an end date", async () => {
    const [nurse, assistant] = (reading() as { answer: { experience: object[] } }).answer.experience;
    const experience = [
      nurse,
      // The Profile says this ended in 2020; this Resume is from when it hadn't.
      { ...assistant, endDate: "" },
      { ...assistant, startDate: "2010", endDate: "2012" },
    ];
    const { cookie, resume } = await readResume(OLD_PROFILE, reading({ experience }));
    const { changes } = await changesOf(cookie, resume.id);
    expect(changes.filter((c) => c.kind === "experience").map((c) => [c.type, c.entry.startDate])).toEqual([
      ["add", "2021-03"],
      ["add", "2010"],
    ]);
  });

  it("keeps back-to-back stints at the same job apart", async () => {
    const [, assistant] = (reading() as { answer: { experience: object[] } }).answer.experience;
    const experience = [
      { ...assistant, startDate: "2020-06", endDate: "2022" },
      { ...assistant, startDate: "2018", endDate: "2020" },
    ];
    const { cookie, resume } = await readResume(OLD_PROFILE, reading({ experience }));
    const { changes } = await changesOf(cookie, resume.id);
    expect(changes.filter((c) => c.kind === "experience").map((c) => [c.type, c.entry.startDate])).toEqual([
      ["add", "2020-06"],
    ]);
  });

  it("won't go over the Profile's limits", async () => {
    const full = Array.from({ length: 100 }, (_, i) => ({ name: `Skill ${i}` }));
    const { cookie, resume } = await readResume({ skills: full });
    const { changes } = await changesOf(cookie, resume.id);
    expect(
      (
        await apply(
          cookie,
          resume.id,
          changes.map((c) => c.id),
        )
      ).status,
    ).toBe(422);
    expect((await list(cookie))[0]!.profileUpdatedAt).toBeNull();
    expect(((await send("get", "/profile", cookie)).body.profile as Profile).experience).toEqual([]);
  });
});
