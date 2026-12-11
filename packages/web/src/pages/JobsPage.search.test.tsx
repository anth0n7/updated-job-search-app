import type { SavedSearch } from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeApi, jobCard } from "@/testing/fake-api";
import { JobsPage } from "./JobsPage";
import { SavedSearchesPage } from "./SavedSearchesPage";

const NURSING: SavedSearch = {
  id: "s1",
  name: "Nursing",
  keywords: "nurse",
  places: ["Columbus, OH"],
  workModes: ["on_site"],
  postedWithinDays: 14,
  newCount: 5,
  tooBroad: false,
  usaJobsNewestOnly: false,
};

const JOBS = [
  { card: jobCard("a", "School Nurse") },
  {
    card: jobCard("b", "Welder", {
      match: null,
      source: {
        name: "Greenhouse",
        url: "https://jobs.example.test/b",
        fetchedAt: "2026-12-01T00:00:00.000Z",
      },
    }),
  },
];

function renderAt(
  path: string,
  savedSearches: SavedSearch[] = [],
  refuseSearch?: { status: number; error: string },
) {
  const api = createFakeApi({ jobs: JOBS, savedSearches, refuseSearch });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/jobs" element={<JobsPage />} />
          <Route path="/jobs/saved-searches" element={<SavedSearchesPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { api, user: userEvent.setup() };
}

const jobButton = (name: RegExp) => screen.queryByRole("button", { name });
const strip = () => screen.findByRole("region", { name: "Saved Search: Nursing" });

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("searching on the Jobs page", () => {
  it("shows the results, and offers to save the search only once it has run", async () => {
    const { user } = renderAt("/jobs");
    await screen.findByRole("button", { name: /^Welder at/ });

    await user.type(screen.getByRole("textbox", { name: "Keywords" }), "nurse");
    expect(screen.queryByRole("button", { name: "Save this search" })).toBeNull();
    await user.click(screen.getByRole("button", { name: "Search" }));

    const results = await screen.findByRole("region", { name: "Search results" });
    expect(results.textContent).toContain("1 result for nurse");
    expect(jobButton(/^School Nurse at/)).not.toBeNull();
    expect(jobButton(/^Welder at/)).toBeNull();

    await user.click(within(results).getByRole("button", { name: "Clear search" }));
    await screen.findByRole("button", { name: /^Welder at/ });
    expect(screen.getByRole<HTMLInputElement>("textbox", { name: "Keywords" }).value).toBe("");
  });

  it("saves a search and opens it", async () => {
    const { user, api } = renderAt("/jobs");
    await user.type(await screen.findByRole("textbox", { name: "Keywords" }), "nurse");
    await user.type(screen.getByRole("textbox", { name: "Place" }), "Columbus, OH");
    await user.selectOptions(screen.getByRole("combobox", { name: "Work mode" }), "On-site");
    await user.selectOptions(screen.getByRole("combobox", { name: "Posted within" }), "14");
    await user.click(screen.getByRole("button", { name: "Search" }));
    await user.click(await screen.findByRole("button", { name: "Save this search" }));
    const name = screen.getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Nursing");
    await user.click(screen.getByRole("button", { name: "Save" }));

    const header = await strip();
    expect(header.textContent).toContain("nurse · Columbus, OH · On-site · posted within 14 days");
    expect(api.writes[0]).toEqual({
      method: "POST",
      path: "/api/saved-searches",
      body: {
        name: "Nursing",
        keywords: "nurse",
        places: ["Columbus, OH"],
        workModes: ["on_site"],
        postedWithinDays: 14,
      },
    });
  });

  it("says when a search is too broad, so the viewer can change it", async () => {
    const error = "This search is too broad. Try fewer or simpler words.";
    const { user } = renderAt("/jobs", [], { status: 422, error });
    await user.type(await screen.findByRole("textbox", { name: "Keywords" }), "a, b, c");
    await user.click(screen.getByRole("button", { name: "Search" }));

    await screen.findByText("Search too broad");
    expect(screen.getByText(error)).not.toBeNull();
    expect(screen.queryByText("Couldn't load Job Listings")).toBeNull();
  });

  it("shows an unscored result's source, and links to the original", async () => {
    renderAt("/jobs?keywords=welder");

    const card = await screen.findByRole("button", { name: /^Welder at/ });
    expect(card.textContent).toContain("Not scored yet");
    expect(card.textContent).toContain("Fetched from Greenhouse");
    expect(within(card).getByRole("link", { name: "Original listing" }).getAttribute("href")).toBe(
      "https://jobs.example.test/b",
    );
  });
});

describe("Saved Searches", () => {
  it("opens from the Jobs page's list to the feed, saying what's new, until ✕", async () => {
    const { user } = renderAt("/jobs", [NURSING]);
    await user.click(await screen.findByRole("link", { name: "Saved Searches, 5 new" }));
    await user.click(await screen.findByRole("button", { name: "Open Nursing" }));

    const header = await strip();
    await within(header).findByText("5 new since your last visit");
    expect(header.textContent).toContain("checked 2h ago");
    expect(jobButton(/^School Nurse at/)).not.toBeNull();
    expect(jobButton(/^Welder at/)).toBeNull();
    // Opened, so nothing is new any more.
    await screen.findByRole("link", { name: "Saved Searches" });

    await user.click(within(header).getByRole("button", { name: "Close Saved Search" }));
    await screen.findByRole("button", { name: /^Welder at/ });
    expect(screen.queryByRole("region", { name: "Saved Search: Nursing" })).toBeNull();
  });

  it("says when USAJobs had more than the newest 500", async () => {
    const { user } = renderAt("/jobs/saved-searches", [{ ...NURSING, usaJobsNewestOnly: true }]);
    await screen.findByText("USAJobs: Showing the newest 500");
    await user.click(screen.getByRole("button", { name: "Open Nursing" }));
    expect((await strip()).textContent).toContain("USAJobs: Showing the newest 500");
    cleanup();

    renderAt("/jobs?search=s1", [NURSING]);
    expect((await strip()).textContent).not.toContain("USAJobs");
  });

  it("says on its row when one is too broad to count", async () => {
    const welding = { ...NURSING, id: "s2", name: "Welding", newCount: 2 };
    renderAt("/jobs/saved-searches", [{ ...NURSING, newCount: 0, tooBroad: true }, welding]);
    const row = (name: string) => screen.getByRole("button", { name: `Open ${name}` }).closest("li")!;
    await screen.findByText("Too broad to count. Try fewer or simpler words.");
    expect(
      within(row("Nursing")).queryByText("Too broad to count. Try fewer or simpler words."),
    ).not.toBeNull();
    expect(within(row("Welding")).queryByText(/Too broad/)).toBeNull();
    expect(within(row("Welding")).getByText("2 new")).toBeDefined();
  });

  it("edits one from its strip", async () => {
    const { user } = renderAt("/jobs?search=s1", [NURSING]);
    await user.click(within(await strip()).getByRole("button", { name: "Edit" }));
    const dialog = screen.getByRole("dialog");
    const keywords = within(dialog).getByRole("textbox", { name: "Keywords" });
    await user.clear(keywords);
    await user.type(keywords, "welder");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await screen.findByRole("button", { name: /^Welder at/ });
    expect((await strip()).textContent).toContain("welder · Columbus, OH");
  });

  it("creates and deletes on its page", async () => {
    vi.spyOn(window, "confirm").mockReturnValue(true);
    const { user } = renderAt("/jobs/saved-searches");
    await user.click(await screen.findByRole("button", { name: "New Saved Search" }));
    await user.type(screen.getByRole("textbox", { name: "Name" }), "Remote work");
    await user.click(screen.getByRole("button", { name: "Save" }));
    expect(screen.getByRole("alert").textContent).toContain("Fill in at least one");
    await user.click(screen.getByRole("button", { name: "Remote" }));
    await user.click(screen.getByRole("button", { name: "Save" }));

    await screen.findByRole("button", { name: "Open Remote work" });
    await user.click(screen.getByRole("button", { name: "Edit Remote work" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));
    await screen.findByText("No Saved Searches yet");
  });

  it("says so when it's gone", async () => {
    const { user } = renderAt("/jobs?search=deleted");
    await screen.findByText("This Saved Search is gone");

    await user.click(screen.getByRole("button", { name: "Back to Jobs" }));
    await screen.findByRole("button", { name: /^Welder at/ });
  });
});
