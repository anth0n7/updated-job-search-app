import type { JobCard, JobDetails, JobListingsResponse, ViewerResponse } from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { JobsPage } from "./JobsPage";

function card(id: string, title: string): JobCard {
  return {
    id,
    title,
    companyName: `${title} Co`,
    companyDomain: null,
    locationText: "United States",
    workMode: "remote",
    salaryText: null,
    checkLocation: false,
    postedAt: "2026-12-01T00:00:00.000Z",
    source: null,
    credits: [],
    match: { label: "good", warnings: [], conflictQuote: null },
    applicationStage: null,
  };
}

const CARDS = [card("a", "Frontend Developer"), card("b", "Web Developer"), card("c", "QA Engineer")];

function details(c: JobCard): JobDetails {
  return {
    ...c,
    description: `About the ${c.title} role.`,
    descriptionPasted: false,
    hiddenBy: null,
    handAdded: false,
    sources: [],
    originalUrl: null,
    closedAt: null,
    listingChangedAt: null,
    applicationId: null,
    unscored: null,
    match: {
      label: "good",
      isLoose: false,
      outOfDate: false,
      summary: `Why ${c.title} is Good.`,
      warnings: ["Check location", "Check this"],
      conflictQuote: null,
      locationQuote: "You must be in our Dayton office three days a week.",
      counts: { met: 2, partial: 1, notMet: 0, unknown: 1 },
      requirements: [
        {
          kind: "skill",
          mustHave: true,
          countsTowardLabel: true,
          verdict: "met",
          verified: true,
          listingQuote: "Style client sites with Tailwind CSS",
          evidenceQuote: "Tailwind CSS",
          evidenceSource: "profile",
        },
        {
          kind: "skill",
          mustHave: true,
          countsTowardLabel: true,
          verdict: "unknown",
          verified: false,
          listingQuote: "Experience with GraphQL APIs",
          evidenceQuote: "Built GraphQL APIs for a retail client",
          evidenceSource: "resume",
        },
        {
          kind: "soft",
          mustHave: false,
          countsTowardLabel: false,
          verdict: "unknown",
          verified: true,
          listingQuote: "Calm and friendly with clients",
          evidenceQuote: "",
          evidenceSource: "none",
        },
      ],
    },
  };
}

// The API, stubbed at fetch: a Demo Account with three Job Listings in For you.
function stubApi() {
  vi.stubGlobal("fetch", async (input: RequestInfo | URL) => {
    const path = String(input);
    const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200 });
    if (path === "/api/session") {
      const body: ViewerResponse = {
        viewer: { name: "Sample User", kind: "demo", expiresAt: null, hasProfile: true },
        signInWithGoogle: true,
      };
      return json(body);
    }
    if (path === "/api/saved-searches") return json({ savedSearches: [], lastCheckedAt: null });
    if (path.startsWith("/api/job-listings?")) {
      const body: JobListingsResponse = {
        jobListings: CARDS,
        counts: { "for-you": 3, new: 0, "not-for-you": 0 },
      };
      return json(body);
    }
    const one = CARDS.find((c) => path === `/api/job-listings/${c.id}`);
    if (one) return json(details(one));
    return new Response(JSON.stringify({ error: "Not found" }), { status: 404 });
  });
}

function renderJobsPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/jobs"]}>
        <JobsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const panel = () => screen.queryByRole("complementary", { name: "Job details" });

async function openFirstJob() {
  const user = userEvent.setup();
  renderJobsPage();
  await user.click(await screen.findByRole("button", { name: /Frontend Developer at/ }));
  await within(panel()!).findByRole("heading", { name: "Frontend Developer" });
  return user;
}

beforeEach(stubApi);
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the job details panel", () => {
  it("opens beside the list, which stays visible", async () => {
    await openFirstJob();

    expect(screen.getByRole("button", { name: /Web Developer at/ })).toBeTruthy();
    expect(within(panel()!).getByText("Why Frontend Developer is Good.")).toBeTruthy();
  });

  it("moves to the next job with j and the previous with k, stopping at the ends", async () => {
    const user = await openFirstJob();

    await user.keyboard("j");
    await within(panel()!).findByRole("heading", { name: "Web Developer" });
    await user.keyboard("j");
    await within(panel()!).findByRole("heading", { name: "QA Engineer" });
    await user.keyboard("j");
    await within(panel()!).findByRole("heading", { name: "QA Engineer" });
    await user.keyboard("k");
    await within(panel()!).findByRole("heading", { name: "Web Developer" });
  });

  it("closes with Esc", async () => {
    const user = await openFirstJob();

    await user.keyboard("{Escape}");

    expect(panel()).toBeNull();
  });

  it("closes when the feed tab changes, since j / k move through that tab's list", async () => {
    const user = await openFirstJob();

    await user.click(screen.getByRole("tab", { name: /^New/ }));

    expect(panel()).toBeNull();
  });

  it("shows each requirement's quotes and markers on the Match tab", async () => {
    await openFirstJob();
    const p = within(panel()!);

    expect(p.getByText("From your Profile")).toBeTruthy();
    expect(p.getByText("Couldn't verify")).toBeTruthy();
    expect(p.getByText("Check location")).toBeTruthy();
    expect(p.getByText("Check this")).toBeTruthy();
    expect(p.getByText(/Doesn't count/)).toBeTruthy();
    expect(p.getByText("“Experience with GraphQL APIs”")).toBeTruthy();
    expect(p.getByRole("tab", { name: /Application/ })).toBeTruthy();
  });
});
