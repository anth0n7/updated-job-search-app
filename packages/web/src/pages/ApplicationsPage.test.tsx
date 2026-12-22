import type { Stage } from "@ardua/shared";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DELETE_HAND_ADDED_CONFIRMATION } from "@/components/ApplicationTab";
import { createFakeApi, jobCard, type FakeApplication, type FakeJob } from "@/testing/fake-api";
import { ApplicationsPage } from "./ApplicationsPage";

const TITLES: Record<Stage, string> = {
  saved: "Frontend Developer",
  applied: "Web Developer",
  interviewing: "QA Engineer",
  offer: "Data Engineer",
  rejected: "Support Engineer",
  withdrawn: "Mobile Developer",
};

// One Application at each Stage.
function oneAtEachStage(): { jobs: FakeJob[]; applications: FakeApplication[] } {
  const entries = Object.entries(TITLES) as [Stage, string][];
  return {
    jobs: entries.map(([stage, title]) => ({ card: jobCard(`job-${stage}`, title) })),
    applications: entries.map(([stage]) => ({
      id: `app-${stage}`,
      jobListingId: `job-${stage}`,
      stage,
      resumeSentId: null,
      timeline: [{ kind: "stage", id: `sc-${stage}`, stage, at: "2026-11-20T12:00:00.000Z" }],
    })),
  };
}

function renderPage() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={client}>
      <MemoryRouter initialEntries={["/applications"]}>
        <ApplicationsPage />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

const group = (name: string) => screen.getByRole("region", { name });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("the Applications page", () => {
  it("groups Applications by Stage, with Rejected and Withdrawn collapsed", async () => {
    createFakeApi(oneAtEachStage());
    renderPage();

    await screen.findByText("Frontend Developer");
    for (const name of ["Saved", "Applied", "Interviewing", "Offer"]) {
      expect(within(group(name)).getAllByRole("listitem")).toHaveLength(1);
    }
    expect(within(group("Applied")).getByText("Web Developer")).toBeTruthy();
    expect(screen.queryByText("Support Engineer")).toBeNull();
    expect(screen.queryByText("Mobile Developer")).toBeNull();

    await userEvent.setup().click(screen.getByRole("button", { name: /Rejected/ }));

    expect(within(group("Rejected")).getByText("Support Engineer")).toBeTruthy();
  });

  it("moves an Application to another group with its Stage dropdown", async () => {
    const api = createFakeApi(oneAtEachStage());
    const user = userEvent.setup();
    renderPage();
    await screen.findByText("Frontend Developer");

    await user.selectOptions(within(group("Saved")).getByRole("combobox", { name: /Stage/ }), "interviewing");

    await vi.waitFor(() => expect(within(group("Interviewing")).getAllByRole("listitem")).toHaveLength(2));
    expect(api.writes).toEqual([
      { method: "POST", path: "/api/applications/app-saved/stage-changes", body: { stage: "interviewing" } },
    ]);
  });

  it("adds a job found elsewhere as a Saved Application, marked as not scored in the demo", async () => {
    const api = createFakeApi({ jobs: [] });
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: "Add a job you found elsewhere" }));
    const dialog = within(await screen.findByRole("dialog"));
    expect(dialog.getByText(/Not scored in the demo/)).toBeTruthy();
    await user.type(dialog.getByRole("textbox", { name: "Job title" }), "Junior Developer");
    await user.type(dialog.getByRole("textbox", { name: "Company" }), "Corner Bakery Software");
    await user.click(dialog.getByRole("button", { name: "Add as Saved" }));

    expect(await within(group("Saved")).findByText("Junior Developer")).toBeTruthy();
    expect(within(group("Saved")).getByText(/Added by hand/)).toBeTruthy();
    expect(api.writes[0]).toMatchObject({
      method: "POST",
      path: "/api/applications/elsewhere",
      body: { title: "Junior Developer", companyName: "Corner Bakery Software" },
    });
  });

  it("marks one whose Job Listing closed or changed, in its row and its panel", async () => {
    const { jobs, applications } = oneAtEachStage();
    Object.assign(
      jobs.find((j) => j.card.id === "job-applied")!,
      {
        closedAt: "2026-12-05T12:00:00.000Z",
        listingChangedAt: "2026-12-03T12:00:00.000Z",
        originalUrl: "https://jobs.example.test/1",
      },
    );
    createFakeApi({ jobs, applications });
    const user = userEvent.setup();
    renderPage();

    await screen.findByText("Web Developer");
    const marks = /No longer listed · The listing changed on Dec 3, 2026/;
    expect(within(group("Applied")).getByText(marks)).toBeTruthy();
    expect(screen.getAllByText(/No longer listed|The listing changed/)).toHaveLength(1);

    await user.click(screen.getByRole("button", { name: /Web Developer at/ }));
    const panel = within(screen.getByRole("complementary", { name: "Job details" }));
    expect(await panel.findByText("No longer listed")).toBeTruthy();
    expect(panel.getByText(/The listing changed on/).textContent).toBe("The listing changed on Dec 3, 2026");
    expect(panel.getByRole("link", { name: /Open original/ })).toHaveProperty(
      "href",
      "https://jobs.example.test/1",
    );
    expect(await panel.findByText(/were frozen when you applied/)).toBeTruthy();
  });

  it("leaves a note being written behind when the panel moves to the next Application", async () => {
    const api = createFakeApi(oneAtEachStage());
    const user = userEvent.setup();
    renderPage();
    const panel = () => within(screen.getByRole("complementary", { name: "Job details" }));
    const noteBox = () => panel().findByRole("textbox", { name: "New note" });
    const go = async (way: "Next" | "Previous", title: string) => {
      await user.click(panel().getByRole("button", { name: `${way} Job Listing` }));
      await panel().findByRole("heading", { level: 2, name: title });
    };

    // Both opened once, so going between them shows no loading in between.
    await user.click(await screen.findByRole("button", { name: /Web Developer at/ }));
    await noteBox();
    await go("Next", "QA Engineer");
    await noteBox();
    await go("Previous", "Web Developer");
    await user.type(await noteBox(), "Web Developer Co offered 95k");

    await go("Next", "QA Engineer");
    expect(await noteBox()).toHaveProperty("value", "");
    await user.type(await noteBox(), "Call on Friday");
    await user.click(panel().getByRole("button", { name: "Add note" }));

    await vi.waitFor(() =>
      expect(api.writes).toEqual([
        {
          method: "POST",
          path: "/api/applications/app-interviewing/notes",
          body: { body: "Call on Friday" },
        },
      ]),
    );
  });

  it("warns before deleting an Application for a job added by hand, then removes both", async () => {
    createFakeApi({
      jobs: [{ card: jobCard("mine", "Junior Developer"), handAdded: true }],
      applications: [
        {
          id: "app1",
          jobListingId: "mine",
          stage: "saved",
          resumeSentId: null,
          timeline: [{ kind: "stage", id: "sc1", stage: "saved", at: "2026-11-20T12:00:00.000Z" }],
        },
      ],
    });
    const confirm = vi.fn(() => true);
    vi.stubGlobal("confirm", confirm);
    const user = userEvent.setup();
    renderPage();

    await user.click(await screen.findByRole("button", { name: /Junior Developer/ }));
    const panel = within(screen.getByRole("complementary", { name: "Job details" }));
    await user.click(await panel.findByRole("button", { name: "Delete Application" }));

    expect(confirm).toHaveBeenCalledWith(DELETE_HAND_ADDED_CONFIRMATION);
    await vi.waitFor(() => expect(screen.queryByText("Junior Developer")).toBeNull());
  });
});
