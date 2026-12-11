import type { ScoringResponse } from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { JobsPage } from "@/pages/JobsPage";
import { createFakeApi, jobCard } from "@/testing/fake-api";

function renderJobs(waitingToBeScored: ScoringResponse, path = "/jobs") {
  createFakeApi({ jobs: [{ card: jobCard("a", "School Nurse") }], viewerKind: "real", waitingToBeScored });
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <JobsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("Job Listings not scored yet, on the Jobs page", () => {
  it.each([
    [{ waiting: 12, standing: "ok" as const }, "12 new Job Listings are being checked"],
    [{ waiting: 1, standing: "ok" as const }, "1 new Job Listing is being checked"],
    [{ waiting: 12, standing: "capped" as const }, "12 new Job Listings not scored yet. You've reached"],
    [
      { waiting: 12, standing: "paused" as const },
      "12 new Job Listings not scored yet. AI scoring is paused.",
    ],
  ])("says how many for %o", async (waiting, text) => {
    renderJobs(waiting);
    expect(await screen.findByText(new RegExp(text.replace(/\./g, "\\.")))).not.toBeNull();
  });

  it.each([
    ["none are waiting", { waiting: 0, standing: "ok" as const }, "/jobs"],
    ["searching, which finds them", { waiting: 12, standing: "ok" as const }, "/jobs?keywords=nurse"],
  ])("says nothing when %s", async (_when, waiting, path) => {
    renderJobs(waiting, path);
    await screen.findByRole("button", { name: /^School Nurse at/ });
    expect(screen.queryByText(/being checked/)).toBeNull();
  });
});
