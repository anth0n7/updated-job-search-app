import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { ThemeProvider } from "@/lib/theme";
import { routes } from "@/routes";
import { createFakeApi, jobCard } from "@/testing/fake-api";

type Options = Omit<Parameters<typeof createFakeApi>[0], "jobs">;

function open(path: string, options: Options = {}, jobs: Parameters<typeof createFakeApi>[0]["jobs"] = []) {
  createFakeApi({ jobs, ...options });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <ThemeProvider>
        <App router={createMemoryRouter(routes, { initialEntries: [path] })} />
      </ThemeProvider>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const hoursAgo = (n: number) => new Date(Date.now() - n * 60 * 60 * 1000).toISOString();

describe("How it works", () => {
  it("shows a signed-out visitor the numbers, per source, with links to the code and the runs", async () => {
    open("/how-it-works", {
      viewerKind: null,
      howItWorks: {
        lastFetch: { at: hoursAgo(2), runUrl: "https://github.com/example/runs/1" },
        overdue: false,
        activeJobListings: 1234,
        newToday: 56,
        matchesThisMonth: 78,
        sources: [{ provider: "greenhouse", companies: 20, active: 1234, newToday: 56, failedBoards: 1 }],
        cutOffCompanies: ["Acme", "Bolt"],
      },
    });

    expect(await screen.findByRole("group", { name: "Last fetch" })).toHaveProperty(
      "textContent",
      expect.stringContaining("2h ago"),
    );
    expect(screen.getByRole("group", { name: "Active Job Listings" })).toHaveProperty(
      "textContent",
      expect.stringContaining("1,234"),
    );
    expect(screen.getByRole("group", { name: "Matches scored this month" })).toHaveProperty(
      "textContent",
      expect.stringContaining("78"),
    );
    const row = screen.getByRole("row", { name: /Greenhouse/ });
    expect(row).toHaveProperty("textContent", expect.stringContaining("20 companies"));
    expect(within(row).getByText("1 board failed")).toBeTruthy();
    expect(screen.getByRole("link", { name: /View the GitHub Actions run/ })).toHaveProperty(
      "href",
      "https://github.com/example/runs/1",
    );
    expect(screen.getByRole("link", { name: /Source code/ })).toBeTruthy();
    expect(screen.getByText(/only the newest 2,000/i).textContent).toContain("Acme, Bolt");
  });

  it("credits Remotive and Remote OK, as their terms require", async () => {
    open("/how-it-works", { viewerKind: null });

    const credit = await screen.findByText(/credited as their terms ask/);
    for (const [name, href] of [
      ["Remotive", "https://remotive.com/"],
      ["Remote OK", "https://remoteok.com/"],
    ]) {
      const link = within(credit).getByRole("link", { name });
      expect(link).toHaveProperty("href", href);
      expect(link.getAttribute("rel")).toBeNull();
    }
  });

  it("works before anything has been fetched", async () => {
    open("/how-it-works", { viewerKind: null });

    expect(await screen.findByRole("group", { name: "Last fetch" })).toHaveProperty(
      "textContent",
      expect.stringContaining("Not yet"),
    );
  });
});

describe("the warning that the last fetch is too long ago", () => {
  it("shows in the app", async () => {
    open("/jobs", { fetchStatus: { lastFetchedAt: hoursAgo(30), overdue: true } });

    expect(await screen.findByText(/last fetched/)).toHaveProperty(
      "textContent",
      expect.stringContaining("1d ago"),
    );
  });

  it("doesn't show otherwise", async () => {
    open("/jobs", { fetchStatus: { lastFetchedAt: hoursAgo(5), overdue: false } });

    await screen.findByRole("tab", { name: /For you/ });
    expect(screen.queryByText(/last fetched/)).toBeNull();
  });
});

describe("a fetched Job Listing", () => {
  it("links to every Job Source it was found on", async () => {
    const sources = [
      { provider: "greenhouse" as const, url: "https://example.com/1", lastSeenAt: hoursAgo(3) },
      { provider: "lever" as const, url: "https://example.com/2", lastSeenAt: hoursAgo(1) },
    ];
    open("/jobs?job=a", {}, [{ card: jobCard("a", "Engineer"), sources }]);

    const panel = await screen.findByRole("complementary", { name: "Job details" });
    const href = async (name: string) =>
      (await within(panel).findByRole("link", { name })).getAttribute("href");
    expect(await href("Greenhouse")).toBe("https://example.com/1");
    expect(await href("Lever")).toBe("https://example.com/2");
  });

  it("links to the original and warns to check its location", async () => {
    const card = jobCard("a", "Engineer", { checkLocation: true });
    const sources = [
      { provider: "greenhouse" as const, url: "https://example.com/1", lastSeenAt: hoursAgo(3) },
    ];
    open("/jobs?job=a", {}, [{ card, sources }]);

    const panel = await screen.findByRole("complementary", { name: "Job details" });
    expect(await within(panel).findByRole("link", { name: /Open original/ })).toHaveProperty(
      "href",
      "https://example.com/1",
    );
    expect(panel).toHaveProperty(
      "textContent",
      expect.stringContaining("From Greenhouse, last checked 3h ago"),
    );
    expect(panel).toHaveProperty("textContent", expect.stringContaining("Check location"));
  });

  // Their terms: a link to its page there, by name, that isn't "nofollow".
  it("credits Remotive and Remote OK on its card and in its details", async () => {
    const credits = [
      { provider: "remotive" as const, url: "https://remotive.com/remote-jobs/1" },
      { provider: "remoteok" as const, url: "https://remoteok.com/remote-jobs/1" },
    ];
    const sources = credits.map((credit) => ({ ...credit, lastSeenAt: hoursAgo(3) }));
    open("/jobs?job=a", {}, [{ card: jobCard("a", "Engineer", { credits }), sources }]);

    const card = await screen.findByRole("button", { name: "Engineer at Engineer Co" });
    const panel = await screen.findByRole("complementary", { name: "Job details" });
    await within(panel).findByText("Engineer");
    for (const place of [card, panel]) {
      for (const [name, href] of [
        ["Remotive", "https://remotive.com/remote-jobs/1"],
        ["Remote OK", "https://remoteok.com/remote-jobs/1"],
      ]) {
        const link = within(place).getByRole("link", { name });
        expect(link).toHaveProperty("href", href);
        expect(link.getAttribute("rel")).toBe("noopener");
      }
    }
  });
});
