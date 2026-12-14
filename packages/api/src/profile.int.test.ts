import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
  FICTIONAL_DEMO_SEED,
} from "@ardua/core/testing";
import {
  PROFILE_ENTRY_LIMITS,
  PROFILE_TEXT_LIMITS,
  type Profile,
  type ProfileResponse,
  type SetupProfileRequest,
  type ViewerResponse,
} from "@ardua/shared";
import request from "supertest";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { sessionCookieFor, startDemo, TEST_AUTH_SECRET, testLogger } from "./testing.ts";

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

// A new real User, signed in, who hasn't been through setup.
async function newUser(): Promise<string> {
  const user = await createUserWithSession(testDb.db, clock);
  return sessionCookieFor(user.sessionToken);
}

// The four required fields, filled in.
const REQUIRED: SetupProfileRequest = {
  homeCity: "Dayton",
  homeState: "OH",
  targetTitles: ["Registered Nurse"],
  level: "mid",
  workModes: ["on_site"],
  acceptablePlaces: ["Dayton, OH"],
};

const getProfile = (cookie: string) => request(app()).get("/api/profile").set("Cookie", cookie);
const setUp = (cookie: string, body: object) =>
  request(app()).post("/api/profile").set("Cookie", cookie).send(body);

describe("setting up a Profile by hand", () => {
  it("starts with no Profile, then saves the required fields with employment types defaulting to full-time", async () => {
    const cookie = await newUser();
    expect((await getProfile(cookie)).body).toEqual({ profile: null } satisfies ProfileResponse);
    const session = await request(app()).get("/api/session").set("Cookie", cookie);
    expect((session.body as ViewerResponse).viewer?.hasProfile).toBe(false);

    const res = await setUp(cookie, REQUIRED);

    expect(res.status).toBe(201);
    const expected: Profile = {
      preferences: {
        ...REQUIRED,
        relatedRolesAllowed: false,
        employmentTypes: ["full_time"],
      } as Profile["preferences"],
      experience: [],
      education: [],
      certifications: [],
      skills: [],
      projects: [],
      years: { professional: [], internships: [] },
    };
    expect(res.body).toEqual(expected);
    expect((await getProfile(cookie)).body).toEqual({ profile: expected });
    const after = await request(app()).get("/api/session").set("Cookie", cookie);
    expect((after.body as ViewerResponse).viewer?.hasProfile).toBe(true);
  });
});

describe("the required fields", () => {
  it.each<{ name: string; change: Partial<Record<keyof SetupProfileRequest, unknown>> }>([
    { name: "no home city", change: { homeCity: undefined } },
    { name: "a blank home city", change: { homeCity: "   " } },
    { name: "no home state", change: { homeState: undefined } },
    { name: "a home state that isn't a US state", change: { homeState: "Ohio" } },
    { name: "no target titles", change: { targetTitles: [] } },
    { name: "a blank target title", change: { targetTitles: [" "] } },
    { name: "the same target title twice", change: { targetTitles: ["Nurse", "nurse"] } },
    { name: "no level", change: { level: undefined } },
    { name: "a level that isn't one of the four", change: { level: "intern" } },
    { name: "no work modes", change: { workModes: [] } },
    { name: "a work mode that isn't one of the three", change: { workModes: ["anywhere"] } },
    { name: "no acceptable places", change: { acceptablePlaces: [] } },
    {
      name: "no employment types (they default to full-time when left out)",
      change: { employmentTypes: [] },
    },
  ])("refuses setup with $name, saving nothing", async ({ change }) => {
    const cookie = await newUser();

    const res = await setUp(cookie, { ...REQUIRED, ...change });

    expect(res.status).toBe(400);
    expect((await getProfile(cookie)).body).toEqual({ profile: null });
  });

  it("refuses the same way when the Profile page leaves one out", async () => {
    const cookie = await newUser();
    await setUp(cookie, REQUIRED);

    const res = await request(app())
      .put("/api/profile/preferences")
      .set("Cookie", cookie)
      .send({ ...REQUIRED, targetTitles: [] });

    expect(res.status).toBe(400);
    expect(((await getProfile(cookie)).body as ProfileResponse).profile?.preferences.targetTitles).toEqual([
      "Registered Nurse",
    ]);
  });
});

describe("entries filled in by hand", () => {
  it("saves setup's entries, each with its own id and no Resume quote, and totals the years", async () => {
    const cookie = await newUser();

    const res = await setUp(cookie, {
      ...REQUIRED,
      relatedRolesAllowed: true,
      employmentTypes: ["full_time", "part_time"],
      experience: [
        {
          title: "Staff Nurse",
          organization: "Miami Valley Hospital",
          field: "Nursing",
          kind: "professional",
          startDate: "2021",
          endDate: "2023",
        },
        {
          title: "Nursing Student Extern",
          organization: "Kettering Health",
          field: "Nursing",
          kind: "internship",
          startDate: "2020-06",
          endDate: "2020-08",
        },
      ],
      education: [{ school: "Wright State University", credential: "B.S.N.", endDate: "2020" }],
      certifications: [{ name: "BLS", issuer: "American Heart Association" }],
      skills: [{ name: "Patient assessment" }],
      projects: [{ name: "Fall-prevention poster" }],
    });

    expect(res.status).toBe(201);
    const profile = res.body as Profile;
    expect(profile.preferences).toMatchObject({
      relatedRolesAllowed: true,
      employmentTypes: ["full_time", "part_time"],
    });
    expect(profile.experience).toEqual([
      expect.objectContaining({ title: "Staff Nurse", partTime: false, endDate: "2023", quote: null }),
      expect.objectContaining({ title: "Nursing Student Extern", kind: "internship" }),
    ]);
    expect(profile.education).toEqual([
      {
        id: expect.any(String),
        quote: null,
        school: "Wright State University",
        credential: "B.S.N.",
        field: null,
        endDate: "2020",
      },
    ]);
    expect(profile.certifications).toEqual([
      {
        id: expect.any(String),
        quote: null,
        name: "BLS",
        issuer: "American Heart Association",
        earnedDate: null,
      },
    ]);
    expect(profile.skills).toEqual([{ id: expect.any(String), quote: null, name: "Patient assessment" }]);
    expect(profile.projects).toEqual([
      { id: expect.any(String), quote: null, name: "Fall-prevention poster", description: "" },
    ]);
    // December 2021 to January 2023.
    expect(profile.years).toEqual({
      professional: [{ field: "Nursing", months: 14, approximate: true }],
      internships: [{ field: "Nursing", months: 3, approximate: false }],
    });
  });

  it("refuses an experience entry that ends before it starts", async () => {
    const cookie = await newUser();
    const entry = { title: "Nurse", organization: "Clinic", field: "Nursing", kind: "professional" };

    const res = await setUp(cookie, {
      ...REQUIRED,
      experience: [{ ...entry, startDate: "2022-05", endDate: "2022-04" }],
    });

    expect(res.status).toBe(400);
  });

  it.each(["0000", "9999-01"])("refuses a year as far out as %s and saves nothing", async (date) => {
    const cookie = await newUser();
    const entry = { title: "Nurse", organization: "Clinic", field: "Nursing", kind: "professional" };

    const res = await setUp(cookie, {
      ...REQUIRED,
      experience: [{ ...entry, startDate: date, endDate: null }],
    });

    expect(res.status).toBe(400);
    expect((await getProfile(cookie)).body).toEqual({ profile: null } satisfies ProfileResponse);
  });

  it("refuses a second setup", async () => {
    const cookie = await newUser();
    await setUp(cookie, REQUIRED);

    const res = await setUp(cookie, { ...REQUIRED, homeCity: "Cincinnati" });

    expect(res.status).toBe(409);
    expect(((await getProfile(cookie)).body as ProfileResponse).profile?.preferences.homeCity).toBe("Dayton");
  });
});

describe("editing on the Profile page", () => {
  const nurse = {
    title: "Staff Nurse",
    organization: "Miami Valley Hospital",
    field: "Nursing",
    kind: "professional",
    startDate: "2021-01",
    endDate: "2021-12",
  };

  it("changes the preferences", async () => {
    const cookie = await newUser();
    await setUp(cookie, REQUIRED);

    const res = await request(app())
      .put("/api/profile/preferences")
      .set("Cookie", cookie)
      .send({ ...REQUIRED, workModes: ["remote", "hybrid"], acceptablePlaces: ["Remote (US)"] });

    expect(res.status).toBe(200);
    expect((res.body as Profile).preferences).toMatchObject({
      workModes: ["remote", "hybrid"],
      acceptablePlaces: ["Remote (US)"],
      employmentTypes: ["full_time"],
    });
  });

  it("adds, edits and deletes entries, and the years follow the entries", async () => {
    const cookie = await newUser();
    await setUp(cookie, REQUIRED);

    const added = await request(app()).post("/api/profile/experience").set("Cookie", cookie).send(nurse);
    expect(added.status).toBe(201);
    const id = (added.body as Profile).experience[0]!.id;
    expect((added.body as Profile).years.professional).toEqual([
      { field: "Nursing", months: 12, approximate: false },
    ]);

    const edited = await request(app())
      .put(`/api/profile/experience/${id}`)
      .set("Cookie", cookie)
      .send({ ...nurse, endDate: "2022-06" });
    expect(edited.status).toBe(200);
    expect((edited.body as Profile).years.professional).toEqual([
      { field: "Nursing", months: 18, approximate: false },
    ]);

    const deleted = await request(app()).delete(`/api/profile/experience/${id}`).set("Cookie", cookie);
    expect(deleted.status).toBe(200);
    expect((deleted.body as Profile).experience).toEqual([]);
    expect((deleted.body as Profile).years.professional).toEqual([]);
  });

  it.each(["education", "certifications", "skills", "projects"] as const)(
    "adds, edits and deletes %s",
    async (kind) => {
      const cookie = await newUser();
      await setUp(cookie, REQUIRED);
      const first = {
        education: { school: "Sinclair College", credential: "A.S." },
        certifications: { name: "ACLS" },
        skills: { name: "Triage" },
        projects: { name: "Shift handoff checklist", description: "A one-page checklist." },
      }[kind];
      const second = {
        ...first,
        ...(kind === "education" ? { school: "Sinclair Community College" } : { name: "Renamed" }),
      };

      const added = await request(app()).post(`/api/profile/${kind}`).set("Cookie", cookie).send(first);
      expect(added.status).toBe(201);
      const [entry] = (added.body as Profile)[kind];
      expect(entry).toMatchObject(first);

      const edited = await request(app())
        .put(`/api/profile/${kind}/${entry!.id}`)
        .set("Cookie", cookie)
        .send(second);
      expect((edited.body as Profile)[kind]).toEqual([expect.objectContaining({ id: entry!.id, ...second })]);

      const deleted = await request(app()).delete(`/api/profile/${kind}/${entry!.id}`).set("Cookie", cookie);
      expect((deleted.body as Profile)[kind]).toEqual([]);
    },
  );

  it("refuses entries before setup is finished", async () => {
    const cookie = await newUser();

    const res = await request(app())
      .post("/api/profile/skills")
      .set("Cookie", cookie)
      .send({ name: "Triage" });

    expect(res.status).toBe(409);
    expect((await getProfile(cookie)).body).toEqual({ profile: null });
  });

  it("can't read, change or delete another account's entries", async () => {
    const owner = await newUser();
    await setUp(owner, { ...REQUIRED, skills: [{ name: "Triage" }] });
    const skillId = ((await getProfile(owner)).body as ProfileResponse).profile!.skills[0]!.id;
    const other = await newUser();
    await setUp(other, REQUIRED);

    const edit = await request(app())
      .put(`/api/profile/skills/${skillId}`)
      .set("Cookie", other)
      .send({ name: "Mine" });
    const del = await request(app()).delete(`/api/profile/skills/${skillId}`).set("Cookie", other);

    expect(edit.status).toBe(404);
    expect(del.status).toBe(404);
    expect(((await getProfile(other)).body as ProfileResponse).profile!.skills).toEqual([]);
    expect(((await getProfile(owner)).body as ProfileResponse).profile!.skills).toEqual([
      { id: skillId, quote: null, name: "Triage" },
    ]);
  });

  it("answers 404 for a kind of entry that doesn't exist", async () => {
    const cookie = await newUser();
    await setUp(cookie, REQUIRED);

    const res = await request(app())
      .post("/api/profile/hobbies")
      .set("Cookie", cookie)
      .send({ name: "Chess" });

    expect(res.status).toBe(404);
  });
});

describe("a Demo Account's Profile", () => {
  it("is the sample User's copy, already set up, with years from its entries", async () => {
    const cookie = await startDemo(app());

    const session = await request(app()).get("/api/session").set("Cookie", cookie);
    const profile = ((await getProfile(cookie)).body as ProfileResponse).profile!;

    expect((session.body as ViewerResponse).viewer?.hasProfile).toBe(true);
    expect(profile.preferences).toMatchObject({ homeCity: "Columbus", homeState: "OH", level: "entry" });
    expect(profile.skills).toContainEqual(expect.objectContaining({ name: "Docker", quote: null }));
    expect(profile.years).toEqual({
      professional: [{ field: "IT support", months: 21, approximate: false }],
      internships: [{ field: "Software development", months: 7, approximate: false }],
    });
  });

  it("can be edited", async () => {
    const cookie = await startDemo(app());
    const profile = ((await getProfile(cookie)).body as ProfileResponse).profile!;

    const res = await request(app())
      .put("/api/profile/preferences")
      .set("Cookie", cookie)
      .send({ ...profile.preferences, homeCity: "Cleveland" });

    expect(res.status).toBe(200);
    expect((res.body as Profile).preferences.homeCity).toBe("Cleveland");
  });

  it("refuses text longer than the cap", async () => {
    const cookie = await startDemo(app());

    const res = await request(app())
      .post("/api/profile/skills")
      .set("Cookie", cookie)
      .send({ name: "x".repeat(PROFILE_TEXT_LIMITS.short + 1) });

    expect(res.status).toBe(400);
  });

  it("refuses an entry past the cap for its list", async () => {
    const cookie = await startDemo(app());
    const seeded = ((await getProfile(cookie)).body as ProfileResponse).profile!.projects.length;
    for (let i = seeded; i < PROFILE_ENTRY_LIMITS.projects; i++) {
      const ok = await request(app())
        .post("/api/profile/projects")
        .set("Cookie", cookie)
        .send({ name: `Project ${i}` });
      expect(ok.status).toBe(201);
    }

    const res = await request(app())
      .post("/api/profile/projects")
      .set("Cookie", cookie)
      .send({ name: "One more" });

    expect(res.status).toBe(422);
    const profile = ((await getProfile(cookie)).body as ProfileResponse).profile!;
    expect(profile.projects).toHaveLength(PROFILE_ENTRY_LIMITS.projects);
  });

  it("goes back to the sample copy on Reset demo", async () => {
    const cookie = await startDemo(app());
    await request(app())
      .post("/api/profile/certifications")
      .set("Cookie", cookie)
      .send({ name: "AWS Cloud Practitioner" });

    await request(app()).post("/api/demo/reset").set("Cookie", cookie);

    const profile = ((await getProfile(cookie)).body as ProfileResponse).profile!;
    expect(profile.certifications).toEqual([]);
  });
});
