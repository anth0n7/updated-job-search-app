import {
  MAX_RESUME_BYTES,
  type ResumeParse,
  type SetupProfileRequest,
  type ViewerResponse,
} from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { ThemeProvider } from "@/lib/theme";
import { routes } from "@/routes";
import { createFakeApi, fakeResume, sampleProfile } from "@/testing/fake-api";

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <App router={router} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
  return { router, client };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

// Skips the Resume step, onto the form.
async function skipResume(user: ReturnType<typeof userEvent.setup>) {
  await user.click(await screen.findByRole("button", { name: /Skip, I'll fill it in/ }));
  await screen.findByRole("heading", { level: 1, name: "Tell us what you're looking for" });
}

// Fills in the four required fields.
async function fillRequired(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByRole("textbox", { name: "Target titles" }), "Registered Nurse{Enter}");
  await user.selectOptions(screen.getByRole("combobox", { name: "Level" }), "mid");
  await user.type(screen.getByRole("textbox", { name: "Home city" }), "Dayton");
  await user.selectOptions(screen.getByRole("combobox", { name: "Home state" }), "OH");
  await user.click(screen.getByRole("button", { name: "On-site" }));
  await user.type(screen.getByRole("textbox", { name: "Acceptable places" }), "Dayton, OH{Enter}");
}

describe("setup for a new User", () => {
  it("opens full screen, without the sidebar, whatever page they open", async () => {
    createFakeApi({ jobs: [], viewerKind: "real" });
    renderApp("/applications");

    expect(await screen.findByRole("heading", { level: 1, name: "Start with your Resume" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).toBeNull();
    expect(screen.getByRole("list", { name: "Setup progress" }).textContent).toContain("Resume");
  });

  it("skips the Resume step, saves the required fields, and then shows the Jobs page", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [], viewerKind: "real" });
    const { router } = renderApp("/jobs");
    await skipResume(user);
    const save = screen.getByRole("button", { name: "Save Profile" });
    expect(save.hasAttribute("disabled")).toBe(true);

    await fillRequired(user);
    await user.click(save);

    expect(await screen.findByRole("heading", { level: 1, name: "You're set up" })).toBeTruthy();
    const expected: SetupProfileRequest = {
      targetTitles: ["Registered Nurse"],
      level: "mid",
      homeCity: "Dayton",
      homeState: "OH",
      workModes: ["on_site"],
      acceptablePlaces: ["Dayton, OH"],
      relatedRolesAllowed: false,
      employmentTypes: ["full_time"],
      experience: [],
      education: [],
      certifications: [],
      skills: [],
      projects: [],
    };
    expect(writes).toEqual([{ method: "POST", path: "/api/profile", body: expected }]);

    await user.click(screen.getByRole("button", { name: "Go to Jobs" }));
    expect(await screen.findByRole("complementary", { name: "Sidebar" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/jobs");
  });

  it("stays on its last step when the session is fetched again, until Go to Jobs", async () => {
    const user = userEvent.setup();
    createFakeApi({ jobs: [], viewerKind: "real" });
    const { client } = renderApp("/jobs");
    await skipResume(user);
    await fillRequired(user);
    await user.click(screen.getByRole("button", { name: "Save Profile" }));
    await screen.findByRole("heading", { level: 1, name: "You're set up" });

    // As when the browser tab is focused again: the session now says the Profile exists.
    await act(() => client.refetchQueries({ queryKey: ["viewer"] }));
    expect(client.getQueryData<ViewerResponse>(["viewer"])?.viewer?.hasProfile).toBe(true);
    // React Query hands the new session to the screen on its next tick.
    await act(() => new Promise((r) => setTimeout(r)));

    expect(screen.getByRole("heading", { level: 1, name: "You're set up" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Go to Jobs" }));
    expect(await screen.findByRole("complementary", { name: "Sidebar" })).toBeTruthy();
  });

  it("can add background entries before saving", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [], viewerKind: "real" });
    renderApp("/jobs");
    await skipResume(user);
    await fillRequired(user);

    await user.click(screen.getByRole("button", { name: "Add experience" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Job title" }), "Staff Nurse");
    await user.type(within(dialog).getByRole("textbox", { name: "Organization" }), "Miami Valley Hospital");
    await user.type(within(dialog).getByRole("textbox", { name: "Field" }), "Nursing");
    await user.type(within(dialog).getByRole("textbox", { name: "Start" }), "2021");
    await user.type(within(dialog).getByRole("textbox", { name: "End" }), "2023-04");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    expect(await screen.findByText("Staff Nurse · Miami Valley Hospital")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Save Profile" }));

    await screen.findByRole("heading", { level: 1, name: "You're set up" });
    expect((writes[0]!.body as SetupProfileRequest).experience).toEqual([
      {
        title: "Staff Nurse",
        organization: "Miami Valley Hospital",
        field: "Nursing",
        kind: "professional",
        startDate: "2021",
        endDate: "2023-04",
        partTime: false,
      },
    ]);
  });

  it("says what's wrong with an entry in its dialog, and doesn't add it", async () => {
    const user = userEvent.setup();
    createFakeApi({ jobs: [], viewerKind: "real" });
    renderApp("/jobs");
    await skipResume(user);

    await user.click(screen.getByRole("button", { name: "Add experience" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Job title" }), "Staff Nurse");
    await user.type(within(dialog).getByRole("textbox", { name: "Organization" }), "Miami Valley Hospital");
    await user.type(within(dialog).getByRole("textbox", { name: "Field" }), "Nursing");
    await user.type(within(dialog).getByRole("textbox", { name: "Start" }), "2022-05");
    await user.type(within(dialog).getByRole("textbox", { name: "End" }), "2022-04");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    expect(within(dialog).getByText("The end can't be before the start")).toBeTruthy();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(screen.queryByText("Staff Nurse · Miami Valley Hospital")).toBeNull();
  });

  it("moves on to Done when the Profile was already saved elsewhere", async () => {
    const user = userEvent.setup();
    const { state, writes } = createFakeApi({ jobs: [], viewerKind: "real" });
    const { router } = renderApp("/jobs");
    await skipResume(user);
    await fillRequired(user);
    // Saved meanwhile in another tab or on another device.
    state.profile = sampleProfile();

    await user.click(screen.getByRole("button", { name: "Save Profile" }));

    expect(await screen.findByRole("heading", { level: 1, name: "You're set up" })).toBeTruthy();
    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual(["POST /api/profile"]);
    await user.click(screen.getByRole("button", { name: "Go to Jobs" }));
    expect(await screen.findByRole("complementary", { name: "Sidebar" })).toBeTruthy();
    expect(router.state.location.pathname).toBe("/jobs");
  });

  it("says why when the server refuses the Profile", async () => {
    const user = userEvent.setup();
    createFakeApi({
      jobs: [],
      viewerKind: "real",
      refuseProfileEdits: { status: 400, error: "Invalid request" },
    });
    renderApp("/jobs");
    await skipResume(user);
    await fillRequired(user);

    await user.click(screen.getByRole("button", { name: "Save Profile" }));

    expect((await screen.findByRole("alert")).textContent).toContain("Couldn't save your Profile");
    expect(screen.getByRole("heading", { level: 1, name: "Tell us what you're looking for" })).toBeTruthy();
  });
});

const PARSE: ResumeParse = {
  homeCity: "Dayton",
  homeState: "OH",
  targetTitles: ["Registered Nurse"],
  level: "mid",
  experience: [
    {
      quote: "Registered Nurse, Dayton General Hospital",
      title: "Registered Nurse",
      organization: "Dayton General Hospital",
      field: "Nursing",
      kind: "professional",
      startDate: "2021-03",
      endDate: null,
      partTime: false,
    },
  ],
  education: [],
  certifications: [],
  skills: [
    { quote: "Wound care", name: "Wound care" },
    { quote: "Epic charting", name: "Epic" },
  ],
  projects: [],
  leftOut: { unverified: 2, incomplete: 1 },
};
const READ = { parse: PARSE, refusal: null };
const PDF = new File(["%PDF-"], "nurse.pdf", { type: "application/pdf" });

const uploadFile = async (user: ReturnType<typeof userEvent.setup>, file = PDF) =>
  user.upload(await screen.findByLabelText("Resume file"), file);
const heading = (name: string) => screen.findByRole("heading", { level: 1, name });

describe("setup from a Resume", () => {
  it("reads an uploaded Resume, and saves what the User reviewed and no sooner", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [], viewerKind: "real", parses: [READ] });
    renderApp("/jobs");

    await uploadFile(user);

    await heading("Check your Profile");
    expect(screen.getByText("Registered Nurse · Dayton General Hospital")).toBeTruthy();
    expect(screen.getByText("“Registered Nurse, Dayton General Hospital”")).toBeTruthy();
    expect(
      screen.getByText(/^2 facts were left out because we couldn't find them word for word/),
    ).toBeTruthy();
    expect(writes.map((w) => w.path)).toEqual(["/api/resumes/file", "/api/resumes/resume1/parse"]);
    const save = screen.getByRole("button", { name: "Save Profile" });
    expect(save.hasAttribute("disabled")).toBe(true);

    await user.click(screen.getByRole("button", { name: "On-site" }));
    await user.type(screen.getByRole("textbox", { name: "Acceptable places" }), "Dayton, OH{Enter}");
    await user.click(screen.getByRole("button", { name: "Remove Epic" }));
    await user.click(screen.getByRole("button", { name: "Edit Wound care" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Skill" }), " nursing");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await user.click(save);

    await heading("You're set up");
    expect(screen.getByText(/judged from your Primary Resume/)).toBeTruthy();
    expect(writes.at(-1)!.body).toMatchObject({
      resumeId: "resume1",
      targetTitles: ["Registered Nurse"],
      level: "mid",
      homeCity: "Dayton",
      homeState: "OH",
      experience: PARSE.experience,
      skills: [{ name: "Wound care nursing", quote: "Wound care" }],
    });
  });

  it("takes pasted text, and shows the redacted copy", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [], viewerKind: "real", parses: [READ] });
    renderApp("/jobs");

    await user.click(await screen.findByRole("button", { name: /Paste the text/ }));
    await user.type(screen.getByRole("textbox", { name: "Resume text" }), "Registered Nurse");
    await user.click(screen.getByRole("button", { name: "Use this text" }));

    await heading("Check your Profile");
    expect(writes[0]).toEqual({
      method: "POST",
      path: "/api/resumes/text",
      body: { text: "Registered Nurse" },
    });
    await user.click(screen.getByRole("button", { name: "View the redacted copy" }));
    const dialog = await screen.findByRole("dialog");
    expect(dialog.textContent).toContain("contact details we can detect");
    expect(dialog.textContent).toContain("[NAME]");
  });

  it.each([
    ["paused", /AI is paused right now/],
    ["capped", /this month's AI limit/],
    ["daily_limit", /5 Resumes read today/],
    ["failed", /We couldn't fill this in/],
  ] as const)("opens the same form empty when the AI can't read it: %s", async (refusal, says) => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [], viewerKind: "real", parses: [{ parse: null, refusal }] });
    renderApp("/jobs");

    await uploadFile(user);

    await heading("Tell us what you're looking for");
    expect(screen.getByText(says)).toBeTruthy();
    await fillRequired(user);
    await user.click(screen.getByRole("button", { name: "Save Profile" }));
    await heading("You're set up");
    expect(writes.at(-1)!.body).toMatchObject({ resumeId: "resume1", experience: [] });
  });

  it("opens the form empty when the server fails too", async () => {
    const user = userEvent.setup();
    createFakeApi({ jobs: [], viewerKind: "real", parses: [] });
    renderApp("/jobs");
    await uploadFile(user);
    await heading("Tell us what you're looking for");
  });

  it("waits while another request is reading the Resume", async () => {
    const user = userEvent.setup();
    const busy = { parse: null, refusal: "in_progress" as const };
    createFakeApi({ jobs: [], viewerKind: "real", parses: [busy, READ] });
    renderApp("/jobs");
    await uploadFile(user);
    await heading("Reading your Resume");
    await heading("Check your Profile");
  });

  it("says why a file was refused, and lets the User try again", async () => {
    const user = userEvent.setup();
    const error = "We couldn't read this file. Paste the text or upload another.";
    createFakeApi({ jobs: [], viewerKind: "real", refuseResume: { status: 422, error } });
    renderApp("/jobs");

    await uploadFile(user);

    expect((await screen.findByRole("alert")).textContent).toBe(error);
    expect(screen.getByRole("button", { name: /Paste the text/ })).toBeTruthy();
  });

  it("doesn't send a file that's too big", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [], viewerKind: "real" });
    renderApp("/jobs");
    const big = new File([new Uint8Array(MAX_RESUME_BYTES + 1)], "big.pdf", { type: "application/pdf" });

    await uploadFile(user, big);

    expect((await screen.findByRole("alert")).textContent).toContain("up to 4 MB");
    expect(writes).toEqual([]);
  });

  it("picks up a Resume added before a reload", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({
      jobs: [],
      viewerKind: "real",
      resumes: [fakeResume({ id: "r9" })],
      parses: [READ],
    });
    renderApp("/jobs");

    await user.click(await screen.findByRole("button", { name: "Continue with this Resume" }));

    await heading("Check your Profile");
    expect(writes.map((w) => w.path)).toEqual(["/api/resumes/r9/parse"]);
  });
});
