import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createFakeApi, jobCard } from "@/testing/fake-api";
import { JobsPage } from "./JobsPage";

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

const panel = () => within(screen.getByRole("complementary", { name: "Job details" }));

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("saving from the Jobs feed", () => {
  it("Save on a job card saves it at Saved, and the card then shows its Stage", async () => {
    const api = createFakeApi({ jobs: [{ card: jobCard("a", "Frontend Developer") }] });
    const user = userEvent.setup();
    renderJobsPage();
    const card = await screen.findByRole("button", { name: /Frontend Developer at/ });

    await user.click(within(card).getByRole("button", { name: "Save" }));

    expect(await within(card).findByText("Saved")).toBeTruthy();
    expect(within(card).queryByRole("button", { name: "Save" })).toBeNull();
    expect(api.writes).toEqual([{ method: "POST", path: "/api/applications", body: { jobListingId: "a" } }]);
    // Saving doesn't open the panel.
    expect(screen.queryByRole("complementary", { name: "Job details" })).toBeNull();
  });

  it("Save in the panel saves it and opens its Application tab", async () => {
    createFakeApi({ jobs: [{ card: jobCard("a", "Frontend Developer") }] });
    const user = userEvent.setup();
    renderJobsPage();
    await user.click(await screen.findByRole("button", { name: /Frontend Developer at/ }));
    await panel().findByRole("heading", { name: "Frontend Developer" });

    await user.click(panel().getByRole("button", { name: "Save" }));

    expect(await panel().findByRole("combobox", { name: "Stage" })).toHaveProperty("value", "saved");
    expect(panel().getByRole("tab", { name: /Application.*Saved/ })).toBeTruthy();
  });
});

describe("the Application tab", () => {
  async function openApplicationTab(savedAt = "2026-11-20T12:00:00.000Z") {
    const api = createFakeApi({
      jobs: [{ card: jobCard("a", "Frontend Developer") }],
      applications: [
        {
          id: "app1",
          jobListingId: "a",
          stage: "saved",
          resumeSentId: null,
          timeline: [{ kind: "stage", id: "sc1", stage: "saved", at: savedAt }],
        },
      ],
    });
    const user = userEvent.setup();
    renderJobsPage();
    await user.click(await screen.findByRole("button", { name: /Frontend Developer at/ }));
    await user.click(await panel().findByRole("tab", { name: /Application/ }));
    await panel().findByRole("combobox", { name: "Stage" });
    return { api, user };
  }

  it("moves the Stage, and the timeline shows the change", async () => {
    const { api, user } = await openApplicationTab();

    await user.selectOptions(panel().getByRole("combobox", { name: "Stage" }), "applied");

    const timeline = panel().getByRole("list", { name: "Timeline" });
    expect(await within(timeline).findByText("Applied")).toBeTruthy();
    expect(api.writes).toEqual([
      { method: "POST", path: "/api/applications/app1/stage-changes", body: { stage: "applied" } },
    ]);
  });

  it("adds, edits and deletes a note in the timeline", async () => {
    const { api, user } = await openApplicationTab();

    await user.type(panel().getByRole("textbox", { name: "New note" }), "Recruiter call Friday");
    await user.click(panel().getByRole("button", { name: "Add note" }));
    const timeline = panel().getByRole("list", { name: "Timeline" });
    expect(await within(timeline).findByText("Recruiter call Friday")).toBeTruthy();

    await user.click(within(timeline).getByRole("button", { name: "Edit note" }));
    const field = within(timeline).getByRole("textbox", { name: "Note" });
    await user.clear(field);
    await user.type(field, "Recruiter call Monday");
    await user.click(within(timeline).getByRole("button", { name: "Save note" }));
    expect(await within(timeline).findByText("Recruiter call Monday")).toBeTruthy();

    vi.stubGlobal("confirm", () => true);
    await user.click(within(timeline).getByRole("button", { name: "Delete note" }));
    await vi.waitFor(() => expect(within(timeline).queryByText("Recruiter call Monday")).toBeNull());
    expect(api.writes.map((w) => `${w.method} ${w.path}`)).toEqual([
      "POST /api/applications/app1/notes",
      "PATCH /api/applications/app1/notes/n1",
      "DELETE /api/applications/app1/notes/n1",
    ]);
  });

  // Local times: a date field works in the browser's own day.
  async function openStageChangeForm() {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(2026, 10, 21, 10, 0));
    const yesterdayEvening = new Date(2026, 10, 20, 18, 0).toISOString();
    const { api, user } = await openApplicationTab(yesterdayEvening);
    const timeline = within(panel().getByRole("list", { name: "Timeline" }));
    await user.click(timeline.getByRole("button", { name: "Edit Stage change" }));
    const saveOn = async (day: string) => {
      fireEvent.change(timeline.getByLabelText("Date"), { target: { value: day } });
      await user.click(timeline.getByRole("button", { name: "Save Stage change" }));
    };
    return { api, user, timeline, saveOn };
  }

  it("dates a Stage change moved to today no later than now", async () => {
    const { api, timeline, saveOn } = await openStageChangeForm();

    await saveOn("2026-11-21");

    expect(await timeline.findByRole("button", { name: "Edit Stage change" })).toBeTruthy();
    expect(api.writes.map((w) => w.body)).toEqual([
      { stage: "saved", at: new Date(2026, 10, 21, 10, 0).toISOString() },
    ]);
  });

  it("keeps the time of day of a Stage change moved to an earlier day", async () => {
    const { api, timeline, saveOn } = await openStageChangeForm();

    await saveOn("2026-11-18");

    expect(await timeline.findByRole("button", { name: "Edit Stage change" })).toBeTruthy();
    expect(api.writes.map((w) => w.body)).toEqual([
      { stage: "saved", at: new Date(2026, 10, 18, 18, 0).toISOString() },
    ]);
  });

  it("says why an edit in the timeline was refused, until it's cancelled", async () => {
    const { user, timeline, saveOn } = await openStageChangeForm();
    // As when the browser's clock is ahead of the server's.
    const answer = globalThis.fetch;
    const error = "A Stage change can't be dated in the future";
    vi.stubGlobal("fetch", (input: RequestInfo | URL, init?: RequestInit) =>
      init?.method === "PATCH"
        ? Promise.resolve(new Response(JSON.stringify({ error }), { status: 400 }))
        : answer(input, init),
    );

    await saveOn("2026-11-21");

    expect((await timeline.findByRole("alert")).textContent).toBe(error);
    await user.click(timeline.getByRole("button", { name: "Cancel" }));
    expect(timeline.queryByRole("alert")).toBeNull();
  });

  it("records the Resume sent", async () => {
    const { api, user } = await openApplicationTab();

    await user.selectOptions(panel().getByRole("combobox", { name: "Resume sent" }), "Sam_Rivera_Resume.pdf");

    await vi.waitFor(() =>
      expect(api.writes).toEqual([
        { method: "PATCH", path: "/api/applications/app1", body: { resumeSentId: "r1" } },
      ]),
    );
  });
});
