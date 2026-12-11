import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "@/App";
import { ThemeProvider } from "@/lib/theme";
import { routes } from "@/routes";
import { createFakeApi, jobCard } from "@/testing/fake-api";

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <App router={createMemoryRouter(routes, { initialEntries: [path] })} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

const acme = (id: string, title: string) => ({ card: jobCard(id, title, { companyName: "Acme" }) });
const JOBS = () => [
  acme("a", "Frontend Developer"),
  acme("b", "Web Developer"),
  { card: jobCard("c", "QA") },
];
const findCard = (name: string) => screen.findByRole("button", { name: new RegExp(`^${name} at`) });
const noCard = (name: string) =>
  waitFor(() => expect(screen.queryByRole("button", { name: new RegExp(`^${name} at`) })).toBeNull());
const panel = () => within(screen.getByRole("complementary", { name: "Job details" }));
const button = (name: string | RegExp) => screen.findByRole("button", { name });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function hideFromCard(user: ReturnType<typeof userEvent.setup>, name: string) {
  await user.click(within(await findCard(name)).getByRole("button", { name: "Hide" }));
}

describe("hiding from the Jobs feed", () => {
  it("Hide on a card takes it out without opening it, and Undo brings it back", async () => {
    createFakeApi({ jobs: JOBS() });
    const user = userEvent.setup();
    renderApp("/jobs");

    await hideFromCard(user, "Frontend Developer");

    await noCard("Frontend Developer");
    expect(screen.queryByRole("complementary", { name: "Job details" })).toBeNull();
    expect((await screen.findByRole("status")).textContent).toContain("Frontend Developer hidden");

    await user.click(await button("Undo"));

    expect(await findCard("Frontend Developer")).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("status")).toBeNull());
  });

  it("offers to hide the whole company, with undo", async () => {
    createFakeApi({ jobs: JOBS() });
    const user = userEvent.setup();
    renderApp("/jobs");
    await hideFromCard(user, "Frontend Developer");

    await user.click(await button("Hide all jobs from Acme?"));

    await noCard("Web Developer");
    expect(await findCard("QA")).toBeTruthy();
    expect(await screen.findByText("Acme hidden")).toBeTruthy();

    await user.click(await button("Undo"));

    expect(await findCard("Web Developer")).toBeTruthy();
  });

  it("Hide in the panel hides it and closes the panel", async () => {
    createFakeApi({ jobs: JOBS() });
    const user = userEvent.setup();
    renderApp("/jobs");
    await user.click(await findCard("Frontend Developer"));
    await panel().findByRole("heading", { name: "Frontend Developer" });

    await user.click(panel().getByRole("button", { name: "Hide" }));

    await noCard("Frontend Developer");
    await waitFor(() => expect(screen.queryByRole("complementary", { name: "Job details" })).toBeNull());
    expect(await button("Undo")).toBeTruthy();
  });

  it("says so when hiding fails, and keeps the card", async () => {
    createFakeApi({ jobs: JOBS(), refuseHiding: true });
    const user = userEvent.setup();
    renderApp("/jobs");

    await hideFromCard(user, "Frontend Developer");

    expect((await screen.findByRole("alert")).textContent).toContain("Something went wrong");
    expect(await findCard("Frontend Developer")).toBeTruthy();
  });
});

describe("a hidden Job Listing in the panel", () => {
  it("says it's hidden, with undo", async () => {
    createFakeApi({ jobs: [{ ...acme("a", "Frontend Developer"), hiddenBy: "job_listing" }] });
    const user = userEvent.setup();
    renderApp("/jobs?job=a");
    expect(await screen.findByText("You hid this Job Listing.")).toBeTruthy();
    expect(panel().queryByRole("button", { name: "Hide" })).toBeNull();

    await user.click(panel().getByRole("button", { name: "Undo" }));

    expect(await panel().findByRole("button", { name: "Hide" })).toBeTruthy();
  });
});

describe("Hidden in Settings", () => {
  it("lists hidden companies and Job Listings, each with undo", async () => {
    createFakeApi({ jobs: JOBS() });
    const user = userEvent.setup();
    renderApp("/jobs");
    await hideFromCard(user, "Frontend Developer");
    await user.click(await button("Hide all jobs from Acme?"));
    await screen.findByText("Acme hidden");
    await user.click(screen.getAllByRole("link", { name: "Settings" })[0]!);
    const hidden = within(await screen.findByRole("region", { name: "Hidden" }));
    expect(await hidden.findByText("Frontend Developer · Acme")).toBeTruthy();

    await user.click(hidden.getByRole("button", { name: "Undo hiding Acme" }));
    await waitFor(() => expect(hidden.queryByRole("button", { name: "Undo hiding Acme" })).toBeNull());
    await user.click(hidden.getByRole("button", { name: "Undo hiding Frontend Developer · Acme" }));

    expect(await hidden.findByText(/you hide show up here/)).toBeTruthy();
  });
});
