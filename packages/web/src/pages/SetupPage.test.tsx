import type { SetupProfileRequest, ViewerResponse } from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { ThemeProvider } from "@/lib/theme";
import { routes } from "@/routes";
import { createFakeApi, sampleProfile } from "@/testing/fake-api";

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

// jsdom has no matchMedia, which the theme reads to follow the system.
beforeEach(() => {
  vi.stubGlobal("matchMedia", () => ({ matches: false, addEventListener() {}, removeEventListener() {} }));
});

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
