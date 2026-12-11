import type { ParseResumeResponse, ProfileChange, ResumeParse } from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeApi, fakeResume, sampleProfile } from "@/testing/fake-api";
import { ProfilePage } from "./ProfilePage";

function show(options: Omit<Parameters<typeof createFakeApi>[0], "jobs"> = {}) {
  const api = createFakeApi({ jobs: [], viewerKind: "real", profile: sampleProfile(), ...options });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/profile"]}>
        <ProfilePage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { api, user: userEvent.setup() };
}
const row = async (name: string) => within(await screen.findByRole("listitem", { name }));
const dialog = async (name: string) => within(await screen.findByRole("dialog", { name }));

const PRIMARY = fakeResume({ id: "r1", fileName: "main.pdf", profileUpdatedAt: "2026-11-02T12:00:00.000Z" });
const SPARE = fakeResume({ id: "r2", fileName: "spare.docx", isPrimary: false });
const READ: ParseResumeResponse = { parse: emptyParse(), refusal: null };
const CHANGES: ProfileChange[] = [
  {
    id: "skills-0",
    type: "add",
    kind: "skills",
    quote: "Wrote Vitest tests",
    entry: { name: "Vitest" },
    current: null,
  },
  {
    id: "education-0",
    type: "change",
    kind: "education",
    quote: "B.S. Computer Science, 2026",
    current: { school: "Ohio State", credential: "B.S.", field: null, endDate: "2025-05" },
    entry: { school: "Ohio State", credential: "B.S.", field: null, endDate: "2026" },
  },
];

function emptyParse(): ResumeParse {
  return {
    homeCity: "",
    homeState: "",
    targetTitles: [],
    level: null,
    experience: [],
    education: [],
    certifications: [],
    skills: [],
    projects: [],
    leftOut: { unverified: 0, incomplete: 0 },
  };
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the Profile page's Resumes", () => {
  it("show which is Primary, and which the Profile was updated from", async () => {
    show({ resumes: [SPARE, PRIMARY] });
    const primary = await row("main.pdf");
    expect(primary.getByText("Primary")).toBeTruthy();
    expect(primary.getByText(/Profile updated Nov 2, 2026/)).toBeTruthy();
    const used = primary.getByRole("button", { name: "Profile updated from this Resume" });
    expect(used.hasAttribute("disabled")).toBe(true);
    const spare = await row("spare.docx");
    expect(spare.queryByText("Primary")).toBeNull();
    expect(spare.getByText("Not used to update your Profile yet")).toBeTruthy();
    expect(spare.getByRole("button", { name: "Update Profile from this Resume" })).toBeTruthy();
  });

  it("change which is Primary, after asking", async () => {
    vi.stubGlobal("confirm", () => true);
    const { api, user } = show({ resumes: [SPARE, PRIMARY] });
    await user.click((await row("spare.docx")).getByRole("button", { name: "Make Primary" }));
    expect(await (await row("spare.docx")).findByText("Primary")).toBeTruthy();
    expect((await row("main.pdf")).queryByText("Primary")).toBeNull();
    expect(api.writes.map((w) => `${w.method} ${w.path}`)).toEqual(["PUT /api/resumes/r2/primary"]);
  });

  it("prompt after an upload, and leave the Profile alone for Not now", async () => {
    const { api, user } = show({ resumes: [PRIMARY] });
    await screen.findByRole("listitem", { name: "main.pdf" });
    await user.click(screen.getByRole("button", { name: "Upload" }));
    await user.type(
      (await dialog("Add a Resume")).getByRole("textbox", { name: "Resume text" }),
      "My Resume",
    );
    await user.click(screen.getByRole("button", { name: "Use this text" }));
    await user.click((await dialog("Update your Profile?")).getByRole("button", { name: "Not now" }));
    expect(screen.queryByRole("dialog")).toBeNull();
    expect((await row("nurse.pdf")).getByText("Not used to update your Profile yet")).toBeTruthy();
    expect(api.writes.map((w) => w.path)).toEqual(["/api/resumes/text"]);
  });

  it("say why an upload was refused", async () => {
    const error = "We couldn't read this file. Paste the text or upload another.";
    const { user } = show({ resumes: [PRIMARY], refuseResume: { status: 422, error } });
    await screen.findByRole("listitem", { name: "main.pdf" });
    await user.click(screen.getByRole("button", { name: "Upload" }));
    await user.upload(await screen.findByLabelText("Resume file"), new File(["x"], "scan.pdf"));
    expect((await screen.findByRole("alert")).textContent).toBe(error);
  });

  it("review the changes and apply the ticked ones", async () => {
    const { api, user } = show({ resumes: [PRIMARY], parses: [READ], profileChanges: CHANGES });
    await screen.findByRole("listitem", { name: "main.pdf" });
    await user.click(screen.getByRole("button", { name: "Upload" }));
    await user.upload(await screen.findByLabelText("Resume file"), new File(["x"], "nurse.pdf"));
    await user.click(await screen.findByRole("button", { name: "Review changes" }));

    const review = await dialog("Update Profile from this Resume");
    expect(await review.findByText(/Finished: May 2025 → 2026/)).toBeTruthy();
    expect(review.getByText("“Wrote Vitest tests”")).toBeTruthy();
    await user.click(review.getByRole("checkbox", { name: /Vitest/ }));
    await user.click(review.getByRole("button", { name: "Apply selected" }));

    const added = await row("nurse.pdf");
    expect(await added.findByRole("button", { name: "Profile updated from this Resume" })).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(api.writes.at(-1)).toMatchObject({ method: "POST", body: { accept: ["education-0"] } });
  });

  it("offer to try again only when reading the Resume failed", async () => {
    const { user } = show({
      resumes: [SPARE],
      parses: [{ parse: null, refusal: "paused" }, { parse: null, refusal: "failed" }, READ],
      profileChanges: CHANGES,
    });
    const review = async () =>
      user.click((await row("spare.docx")).getByRole("button", { name: "Update Profile from this Resume" }));
    await review();
    expect((await screen.findByRole("alert")).textContent).toContain("AI is paused");
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Close for now" }));

    await review();
    await user.click(await screen.findByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("checkbox", { name: /Vitest/ })).toBeTruthy();
  });

  it("need a new Primary Resume before deleting the Primary one", async () => {
    const { api, user } = show({ resumes: [SPARE, PRIMARY] });
    await user.click((await row("main.pdf")).getByRole("button", { name: "Delete main.pdf" }));
    const asked = await dialog("Delete this Resume?");
    const confirm = asked.getByRole("button", { name: "Delete Resume" });
    expect(confirm.hasAttribute("disabled")).toBe(true);
    await user.selectOptions(asked.getByRole("combobox", { name: "New Primary Resume" }), "r2");
    await user.click(confirm);
    expect(await (await row("spare.docx")).findByText("Primary")).toBeTruthy();
    expect(screen.queryByRole("listitem", { name: "main.pdf" })).toBeNull();
    expect(api.writes.map((w) => `${w.method} ${w.path}`)).toEqual(["DELETE /api/resumes/r1?newPrimary=r2"]);
  });

  it("warn that the only one takes its Matches with it", async () => {
    const { user } = show({ resumes: [PRIMARY] });
    await user.click((await row("main.pdf")).getByRole("button", { name: "Delete main.pdf" }));
    const asked = await dialog("Delete this Resume?");
    expect(asked.getByText(/its Matches are deleted too/)).toBeTruthy();
    await user.click(asked.getByRole("button", { name: "Delete Resume" }));
    expect(await screen.findByText(/Until you add one, your Matches are Loose Matches/)).toBeTruthy();
  });

  it("stop at 10, and are read-only in the demo", async () => {
    show({
      resumes: Array.from({ length: 10 }, (_, i) => fakeResume({ id: `r${i}`, fileName: `${i}.pdf` })),
    });
    await screen.findByText(/the most you can keep/);
    expect(screen.getByRole("button", { name: "Upload" }).hasAttribute("disabled")).toBe(true);
    cleanup();
    show({ viewerKind: "demo", resumes: [PRIMARY] });
    expect(await screen.findByText(/Uploads are off in the demo/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Upload" }).hasAttribute("disabled")).toBe(true);
    expect((await row("main.pdf")).queryByRole("button", { name: "Delete main.pdf" })).toBeNull();
  });
});
