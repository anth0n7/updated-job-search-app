import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeApi } from "@/testing/fake-api";
import { ProfilePage } from "./ProfilePage";

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/profile"]}>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const section = (name: string) => screen.getByRole("region", { name });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the Profile page", () => {
  it("shows the preferences, every list of entries, and the years worked out from the entries", async () => {
    createFakeApi({ jobs: [] });
    renderPage();

    await screen.findByText("Junior Software Engineer, Frontend Developer");
    const prefs = section("What you're looking for");
    expect(within(prefs).getByText("Entry")).toBeTruthy();
    expect(within(prefs).getByText("Columbus, OH")).toBeTruthy();
    expect(within(prefs).getByText("Remote (US) · Hybrid in Columbus, OH")).toBeTruthy();
    expect(within(prefs).getByText("Allowed")).toBeTruthy();
    expect(within(prefs).getByText("Full-time")).toBeTruthy();

    const experience = section("Experience");
    expect(within(experience).getByText("IT support: 1 yr 6 mo (approximate)")).toBeTruthy();
    expect(within(experience).getByText("Internships · Software development: 7 mo")).toBeTruthy();
    expect(within(experience).getByText("IT Help Desk Assistant · The Ohio State University")).toBeTruthy();
    expect(
      within(experience).getByText("2022 – May 2024 (approximate) · Professional · IT support · Part-time"),
    ).toBeTruthy();
    expect(within(section("Education")).getByText("B.S. Computer Science")).toBeTruthy();
    expect(within(section("Certifications")).getByText("None yet")).toBeTruthy();
    expect(within(section("Projects")).getByText("Budget Buddy")).toBeTruthy();
    // Facts not from a Resume are marked as such; skills share one key line.
    const skills = section("Skills");
    expect(within(skills).getByText("Docker").closest("li")?.textContent).toContain("(from your Profile)");
    expect(within(skills).getByText("TypeScript").closest("li")?.textContent).not.toContain(
      "from your Profile",
    );
    expect(within(skills).getByText("From your Profile, not a Resume")).toBeTruthy();
  });

  it("edits the preferences", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [] });
    renderPage();
    await screen.findByText("Columbus, OH");

    await user.click(within(section("What you're looking for")).getByRole("button", { name: "Edit" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "On-site" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Remote (US) · Hybrid or on-site in Columbus, OH")).toBeTruthy();
    expect(writes).toEqual([
      {
        method: "PUT",
        path: "/api/profile/preferences",
        body: expect.objectContaining({ workModes: ["remote", "hybrid", "on_site"], homeCity: "Columbus" }),
      },
    ]);
  });

  it("adds, edits and deletes entries", async () => {
    const user = userEvent.setup();
    vi.stubGlobal("confirm", () => true);
    const { writes } = createFakeApi({ jobs: [] });
    renderPage();
    await screen.findByText("Budget Buddy");

    await user.click(within(section("Skills")).getByRole("button", { name: "Add skill" }));
    let dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Skill" }), "Figma");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));
    expect(await within(section("Skills")).findByText("Figma")).toBeTruthy();

    await user.click(
      screen.getByRole("button", { name: "Edit IT Help Desk Assistant · The Ohio State University" }),
    );
    dialog = await screen.findByRole("dialog");
    const end = within(dialog).getByRole("textbox", { name: "End" });
    await user.clear(end);
    await user.type(end, "2024-08");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(await screen.findByText(/2022 – Aug 2024/)).toBeTruthy();

    await user.click(screen.getByRole("button", { name: "Delete Budget Buddy" }));
    expect(await within(section("Projects")).findByText("None yet")).toBeTruthy();

    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([
      "POST /api/profile/skills",
      "PUT /api/profile/experience/exp2",
      "DELETE /api/profile/projects/pr1",
    ]);
    expect(writes[0]!.body).toEqual({ name: "Figma" });
    expect(writes[1]!.body).toMatchObject({ endDate: "2024-08", startDate: "2022", kind: "professional" });
  });

  it("deletes a skill from its chip or from its dialog, after asking", async () => {
    const user = userEvent.setup();
    const answers = [false, true, true];
    vi.stubGlobal("confirm", () => answers.shift());
    const { writes } = createFakeApi({ jobs: [] });
    renderPage();
    const skills = await screen.findByRole("region", { name: "Skills" });
    await within(skills).findByText("Docker");

    // Cancelling the question keeps the dialog open and the skill.
    await user.click(within(skills).getByRole("button", { name: "Edit Docker" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(screen.getByRole("dialog")).toBeTruthy();
    expect(writes).toEqual([]);

    await user.click(within(dialog).getByRole("button", { name: "Delete" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    await user.click(within(skills).getByRole("button", { name: "Delete TypeScript" }));

    expect(writes.map((w) => `${w.method} ${w.path}`)).toEqual([
      "DELETE /api/profile/skills/sk2",
      "DELETE /api/profile/skills/sk1",
    ]);
    expect(await within(skills).findByText("None yet")).toBeTruthy();
  });

  it("says what's wrong with an entry in its dialog, and sends nothing", async () => {
    const user = userEvent.setup();
    const { writes } = createFakeApi({ jobs: [] });
    renderPage();
    await screen.findByText("Budget Buddy");

    await user.click(
      screen.getByRole("button", { name: "Edit IT Help Desk Assistant · The Ohio State University" }),
    );
    const dialog = await screen.findByRole("dialog");
    const end = within(dialog).getByRole("textbox", { name: "End" });
    await user.clear(end);
    await user.type(end, "2021");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect((await within(dialog).findByRole("alert")).textContent).toBe("The end can't be before the start");
    expect(writes).toEqual([]);
  });

  it("shows the server's refusal and keeps the dialog open", async () => {
    const user = userEvent.setup();
    createFakeApi({ jobs: [], refuseProfileEdits: { status: 422, error: "You can't add more of these" } });
    renderPage();
    await screen.findByText("Budget Buddy");

    await user.click(within(section("Projects")).getByRole("button", { name: "Add project" }));
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByRole("textbox", { name: "Project" }), "One more");
    await user.click(within(dialog).getByRole("button", { name: "Add" }));

    expect((await within(dialog).findByRole("alert")).textContent).toBe("You can't add more of these");
    expect(screen.getByRole("dialog")).toBeTruthy();
  });
});
