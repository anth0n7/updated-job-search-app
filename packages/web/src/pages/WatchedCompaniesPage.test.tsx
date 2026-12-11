import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeApi } from "@/testing/fake-api";
import { ApplicationsPage } from "./ApplicationsPage";
import { WatchedCompaniesPage } from "./WatchedCompaniesPage";

const ACME = {
  provider: "lever" as const,
  board: "acme",
  companyName: "Acme",
  jobListings: 12,
  sampleTitles: ["Welder", "Robotics Engineer"],
  alreadyWatched: false,
};

function renderPage(options: Partial<Parameters<typeof createFakeApi>[0]>) {
  const api = createFakeApi({ jobs: [], viewerKind: "real", ...options });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/jobs/companies"]}>
        <Routes>
          <Route path="/jobs/companies" element={<WatchedCompaniesPage />} />
          <Route path="/applications" element={<ApplicationsPage />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
  return { api, user: userEvent.setup() };
}

async function find(user: ReturnType<typeof userEvent.setup>, query: string) {
  await user.click(await screen.findByRole("button", { name: "Add a Watched Company" }));
  await user.type(screen.getByRole("textbox", { name: "Company name or link" }), query);
  await user.click(screen.getByRole("button", { name: "Find" }));
}

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("the Watched Companies page", () => {
  it("adds a company once it's confirmed, under the name the User gives it", async () => {
    const { api, user } = renderPage({ foundBoards: { boards: [ACME], problem: null } });
    await find(user, "acme");

    await screen.findByText("Robotics Engineer");
    expect(api.writes.map((w) => w.path)).toEqual(["/api/watched-companies/find"]);
    const name = screen.getByRole("textbox", { name: "Company name" });
    await user.clear(name);
    await user.type(name, "Acme Robotics");
    await user.click(screen.getByRole("button", { name: "Add this company" }));

    expect((await screen.findByRole("status")).textContent).toContain(
      "Acme Robotics is now watched, with 12 Job Listings.",
    );
    expect(api.writes.at(-1)!.body).toEqual({
      provider: "lever",
      board: "acme",
      companyName: "Acme Robotics",
    });
    expect(await screen.findByText("You can add 9 more this month (up to 10)")).not.toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("offers to add the Job Listing by hand for a site it can't watch", async () => {
    const { user } = renderPage({ foundBoards: { boards: [], problem: "unsupported" } });
    await find(user, "careers.example.test");
    await user.click(await screen.findByRole("link", { name: "Add a job you found elsewhere" }));
    expect(await screen.findByRole("dialog", { name: "Add a job you found elsewhere" })).not.toBeNull();
  });

  it("doesn't offer to add one that's already watched", async () => {
    const { user } = renderPage({
      foundBoards: { boards: [{ ...ACME, alreadyWatched: true }], problem: null },
    });
    await find(user, "acme");
    await screen.findByText("Already a Watched Company");
    expect(screen.queryByRole("button", { name: "Add this company" })).toBeNull();
  });

  it.each([
    ["a Demo Account", { viewerKind: "demo" as const }],
    ["a User at the month's limit", { watchedCompanies: { companies: [], additionsLeft: 0 } }],
  ])("doesn't let %s add one", async (_who, options) => {
    renderPage(options);
    const button = await screen.findByRole("button", { name: "Add a Watched Company" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
  });
});
