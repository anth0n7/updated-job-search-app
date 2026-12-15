import type { ScoreRefusal } from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ThemeProvider } from "@/lib/theme";
import { createFakeApi, jobCard, sampleProfile, type FakeJob } from "@/testing/fake-api";
import { JobsPage } from "./JobsPage";
import { SettingsPage } from "./PlaceholderPages";

type Options = Omit<Parameters<typeof createFakeApi>[0], "jobs"> & Pick<FakeJob, "pasted">;

function show(page: "/jobs" | "/jobs?job=a" | "/jobs?tab=not-for-you&job=a" | "/settings") {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[page]}>
        <ThemeProvider>{page === "/settings" ? <SettingsPage /> : <JobsPage />}</ThemeProvider>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

// Opens the details of one unscored Job Listing.
function openJob(unscored: FakeJob["unscored"], { pasted, ...options }: Options = {}) {
  const api = createFakeApi({
    jobs: [{ card: jobCard("a", "Ward Nurse"), unscored, pasted }],
    profile: sampleProfile(),
    ...options,
  });
  show("/jobs?job=a");
  return { api, user: userEvent.setup() };
}
const READY = { reason: "ready", detail: null } as const;
const panel = async () => within(await screen.findByRole("complementary", { name: "Job details" }));
const SCORE = { method: "POST", path: "/api/job-listings/a/score", body: undefined };

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("opening a Job Listing whose Match is out of date", () => {
  const outOfDate = (options: Options = {}) => {
    const card = jobCard("a", "Ward Nurse", {
      match: { label: "good", warnings: ["From a Resume you deleted"], conflictQuote: null },
    });
    const api = createFakeApi({
      jobs: [{ card, outOfDate: true }],
      viewerKind: "real",
      profile: sampleProfile(),
      ...options,
    });
    show("/jobs?job=a");
    return api;
  };

  it("scores it again, once", async () => {
    const api = outOfDate();
    expect(await (await panel()).findByText(/Judged against your Primary Resume/)).toBeTruthy();
    expect((await panel()).queryByText(/out of date/)).toBeNull();
    expect(api.writes).toEqual([SCORE]);
  });

  it("keeps showing the old Match, and why, when it can't", async () => {
    const api = outOfDate({ scoring: ["capped"] });
    expect(await (await panel()).findByText(/You've reached your AI limit/)).toBeTruthy();
    expect((await panel()).getByText("Why Ward Nurse is good.")).toBeTruthy();
    expect((await panel()).getByText("From a Resume you deleted")).toBeTruthy();
    expect(api.writes).toEqual([SCORE]);
  });
});

describe("opening an unscored Job Listing", () => {
  it("scores it on the spot and shows the Match", async () => {
    const { api } = openJob(READY, { viewerKind: "real" });
    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
    expect(api.writes).toEqual([SCORE]);
  });

  it.each<[ScoreRefusal, string]>([
    ["capped", "Not scored yet"],
    ["paused", "AI scoring is paused"],
  ])("says why it wasn't scored, and doesn't keep asking: %s", async (refusal, message) => {
    const { api, user } = openJob(READY, { viewerKind: "real", scoring: [refusal] });
    expect(await (await panel()).findByText(message)).toBeTruthy();
    expect((await panel()).getByText("About the Ward Nurse role.")).toBeTruthy();
    await user.click((await panel()).getByRole("button", { name: "Close" }));
    await user.click(await screen.findByRole("button", { name: /Ward Nurse at/ }));
    expect(await (await panel()).findByText(message)).toBeTruthy();
    expect(api.writes).toEqual([SCORE]);
  });

  it.each(["failed", "error"] as const)("offers to try again when scoring fails: %s", async (outcome) => {
    const { user } = openJob(READY, { viewerKind: "real", scoring: [outcome] });
    await user.click(await (await panel()).findByRole("button", { name: "Try again" }));
    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
  });

  it("keeps showing Scoring now while another request scores it, then shows the Match", async () => {
    const { api } = openJob(READY, { viewerKind: "real", scoring: ["in_progress", "in_progress"] });
    expect(await (await panel()).findByText("Scoring now")).toBeTruthy();
    await vi.waitFor(() => expect(api.writes).toEqual([SCORE, SCORE]), 3000);
    expect((await panel()).getByText("Scoring now")).toBeTruthy();
    expect(
      await (await panel()).findByText("Why Ward Nurse is good.", undefined, { timeout: 3000 }),
    ).toBeTruthy();
    expect(api.writes).toEqual([SCORE, SCORE, SCORE]);
  });

  it("says which Profile filter ruled it out, without scoring", async () => {
    const { api } = openJob({ reason: "outside_profile", detail: "It's remote." }, { viewerKind: "real" });
    expect(await (await panel()).findByText("Outside your Profile")).toBeTruthy();
    expect((await panel()).getByText("It's remote.")).toBeTruthy();
    expect(api.writes).toEqual([]);
  });
});

describe("Paste full description", () => {
  const NO_DETAIL = { reason: "not_enough_detail", detail: null } as const;

  it("saves the pasted text, then scores it", async () => {
    const { api, user } = openJob(NO_DETAIL, { viewerKind: "real" });
    expect(await (await panel()).findByText("Not enough detail to match")).toBeTruthy();
    await user.click((await panel()).getByRole("button", { name: "Paste full description" }));
    const field = (await panel()).getByRole("textbox", { name: "Full description" });

    await user.click(field);
    await user.paste("Too short");
    expect((await panel()).getByRole("button", { name: "Save and get a Match" })).toHaveProperty(
      "disabled",
      true,
    );
    await user.clear(field);
    const text = "We need a nurse. ".repeat(20).trim();
    await user.paste(text);
    await user.click((await panel()).getByRole("button", { name: "Save and get a Match" }));

    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
    expect(api.writes).toEqual([
      { method: "PUT", path: "/api/job-listings/a/description", body: { description: text } },
      SCORE,
    ]);
  });

  const NEW_TEXT = "We need a better nurse. ".repeat(20).trim();
  const PASTE = { method: "PUT", path: "/api/job-listings/a/description", body: { description: NEW_TEXT } };
  async function replaceWithNewText(user: ReturnType<typeof userEvent.setup>) {
    await user.click(await (await panel()).findByRole("button", { name: "Replace description" }));
    await user.click((await panel()).getByRole("textbox", { name: "Full description" }));
    await user.paste(NEW_TEXT);
    await user.click((await panel()).getByRole("button", { name: "Save and get a Match" }));
  }

  it("replaces a wrong pasted text that was already scored here, and scores it again", async () => {
    const { api, user } = openJob(READY, { viewerKind: "real", pasted: "The wrong text." });
    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
    await replaceWithNewText(user);
    await vi.waitFor(() => expect(api.writes).toEqual([SCORE, PASTE, SCORE]));
    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
    expect((await panel()).getByText(NEW_TEXT)).toBeTruthy();
    expect((await panel()).queryByRole("textbox", { name: "Full description" })).toBeNull();
  });

  it("replaces one that couldn't be scored, and scores it again", async () => {
    const { api, user } = openJob(READY, {
      viewerKind: "real",
      pasted: "The wrong text.",
      scoring: ["failed"],
    });
    expect(await (await panel()).findByText("Couldn't get a Match")).toBeTruthy();
    await replaceWithNewText(user);
    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
    expect(api.writes).toEqual([SCORE, PASTE, SCORE]);
  });

  it("replaces one that's still being scored", async () => {
    const { api, user } = openJob(READY, {
      viewerKind: "real",
      pasted: "The wrong text.",
      scoring: ["in_progress", "in_progress"],
    });
    expect(await (await panel()).findByText("Scoring now")).toBeTruthy();
    await replaceWithNewText(user);
    expect(
      await (await panel()).findByText("Why Ward Nurse is good.", undefined, { timeout: 4000 }),
    ).toBeTruthy();
    expect((await panel()).getByText(NEW_TEXT)).toBeTruthy();
    // Both texts' scoring must finish, or a late request lands in the next test's fake API.
    const scores = () => api.writes.filter((w) => w.path === SCORE.path);
    await vi.waitFor(() => expect(scores()).toHaveLength(4), { timeout: 4000 });
  });

  it("isn't offered for a Job Listing that came with its full description", async () => {
    openJob(READY, { viewerKind: "real" });
    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
    expect((await panel()).queryByRole("button", { name: "Replace description" })).toBeNull();
  });

  it("shows why the text couldn't be saved", async () => {
    const { user } = openJob(NO_DETAIL, {
      viewerKind: "real",
      refusePaste: { status: 409, error: "This Job Listing already has a full description" },
    });
    await user.click(await (await panel()).findByRole("button", { name: "Paste full description" }));
    await user.click((await panel()).getByRole("textbox", { name: "Full description" }));
    await user.paste("We need a nurse. ".repeat(20));
    await user.click((await panel()).getByRole("button", { name: "Save and get a Match" }));
    expect((await (await panel()).findByRole("alert")).textContent).toContain(
      "already has a full description",
    );
  });

  it("is off in the demo", async () => {
    openJob(NO_DETAIL);
    const button = await (await panel()).findByRole("button", { name: "Paste full description" });
    await vi.waitFor(() => expect(button).toHaveProperty("disabled", true));
  });
});

describe("Score this job in the demo", () => {
  it("waits to be asked, showing the live Matches left", async () => {
    const { api, user } = openJob(READY, { liveMatchesLeft: 3 });
    expect(await (await panel()).findByText(/You have 3 of 5 left/)).toBeTruthy();
    expect(api.writes).toEqual([]);
    await user.click((await panel()).getByRole("button", { name: "Score this job" }));
    expect(await (await panel()).findByText("Why Ward Nurse is good.")).toBeTruthy();
    expect(api.writes).toEqual([SCORE]);
  });

  it("is gone once they're used up", async () => {
    openJob(READY, { liveMatchesLeft: 0 });
    expect(await (await panel()).findByText("No live Matches left")).toBeTruthy();
    expect((await panel()).queryByRole("button", { name: "Score this job" })).toBeNull();
  });

  it("says when the visitor's network has none left today", async () => {
    const { user } = openJob(READY, { scoring: ["demo_address_limit"] });
    await user.click(await (await panel()).findByRole("button", { name: "Score this job" }));
    expect(await (await panel()).findByText("No live Matches left today")).toBeTruthy();
  });
});

it("shows a conflict's reason and words on its card", async () => {
  const card = jobCard("a", "Ward Nurse");
  card.match = { ...card.match!, conflictQuote: "in our Dayton office" };
  createFakeApi({ jobs: [{ card }], profile: sampleProfile() });
  show("/jobs?tab=not-for-you&job=a");
  expect((await screen.findByText("Location conflict:")).parentElement!.textContent).toBe(
    "Location conflict: “in our Dayton office”",
  );
});

it("sorts the feed into tabs: a conflict under Probably not for you, and what's new since the last visit under New", async () => {
  const conflicted = jobCard("c", "Ward Nurse");
  conflicted.match = { ...conflicted.match!, conflictQuote: "in our Dayton office" };
  createFakeApi({
    jobs: [
      { card: jobCard("a", "School Nurse"), isNew: true },
      { card: jobCard("b", "Welder") },
      { card: conflicted },
    ],
    profile: sampleProfile(),
  });
  show("/jobs");
  const user = userEvent.setup();
  const tabs = within(await screen.findByRole("tablist", { name: "Jobs feed" }));
  const tab = (name: string) => tabs.getByRole("tab", { name: new RegExp(`^${name}`) });
  // Once the tab's Job Listings have loaded.
  const shows = (titles: string[]) =>
    waitFor(() => {
      const panel = within(screen.getByRole("tabpanel"));
      const listed = ["School Nurse", "Welder", "Ward Nurse"].filter((title) => panel.queryByText(title));
      expect(listed).toEqual(titles);
    });

  await shows(["School Nurse", "Welder"]);
  expect(["For you", "New", "Probably not for you"].map((name) => tab(name).textContent)).toEqual([
    "For you2",
    "New1",
    "Probably not for you1",
  ]);
  await user.click(tab("New"));
  await shows(["School Nurse"]);
  await user.click(tab("Probably not for you"));
  await shows(["Ward Nurse"]);
});

describe("AI usage in Settings", () => {
  it("shows a User this month's usage against their limit", async () => {
    createFakeApi({
      jobs: [],
      viewerKind: "real",
      aiUsage: { usedMicroUsd: 250_000, limitMicroUsd: 1_000_000, resetsAt: "2027-01-01T00:00:00.000Z" },
    });
    show("/settings");
    const section = await screen.findByRole("region", { name: "AI usage this month" });
    await vi.waitFor(() =>
      expect(section.textContent).toContain("$0.25 of $1.00 used. Starts again on January 1."),
    );
  });

  it("shows a visitor their live Matches", async () => {
    createFakeApi({ jobs: [], liveMatchesLeft: 2 });
    show("/settings");
    const section = await screen.findByRole("region", { name: "Live Matches" });
    await vi.waitFor(() => expect(section.textContent).toContain("2 of 5 left"));
  });
});
