import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { createMemoryRouter } from "react-router";
import { afterEach, describe, expect, it, vi } from "vitest";
import { App } from "./App";
import { routes } from "./routes";
import { ThemeProvider } from "@/lib/theme";
import { createFakeApi, sampleProfile } from "@/testing/fake-api";

function renderApp(path: string) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  return render(
    <ThemeProvider>
      <QueryClientProvider client={client}>
        <App router={router} />
      </QueryClientProvider>
    </ThemeProvider>,
  );
}

// The form that starts Google sign-in, found by its button.
const googleForm = (within: HTMLElement | Document = document) => {
  const button = [...within.querySelectorAll("button")].find((b) => b.textContent === "Sign in with Google");
  return button?.closest("form") ?? null;
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  window.history.replaceState(null, "", "/");
});

describe("a signed-out visitor", () => {
  it("sees the landing page, whatever page they open", async () => {
    createFakeApi({ jobs: [], viewerKind: null });
    renderApp("/applications");

    expect(
      await screen.findByRole("heading", { level: 1, name: "Find the roles you'd actually get." }),
    ).toBeTruthy();
    expect(screen.getByRole("button", { name: /Try the demo/ })).toBeTruthy();
    expect(screen.getByRole("link", { name: "How it works" }).getAttribute("href")).toBe("/how-it-works");
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).toBeNull();
    const form = googleForm();
    expect(form?.getAttribute("method")).toBe("post");
    expect(form?.getAttribute("action")).toBe("/api/sign-in/google");
  });

  it("isn't offered Google sign-in where it's off", async () => {
    createFakeApi({ jobs: [], viewerKind: null, signInWithGoogle: false });
    renderApp("/");

    await screen.findByRole("button", { name: /Try the demo/ });
    expect(googleForm()).toBeNull();
  });

  it("is told signup is invite-only, with the address they used", async () => {
    window.history.replaceState(null, "", "/#sign-in-error=invite_only&email=stranger%40example.com");
    createFakeApi({ jobs: [], viewerKind: null });
    renderApp("/");

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "Signup is invite-only. stranger@example.com isn't on the list. Try the demo instead.",
    );
    // The address leaves the address bar at once.
    expect(window.location.hash).toBe("");
  });

  it("is told when their account is disabled", async () => {
    window.history.replaceState(null, "", "/#sign-in-error=account_disabled");
    createFakeApi({ jobs: [], viewerKind: null });
    renderApp("/");

    expect((await screen.findByRole("alert")).textContent).toBe("This account is disabled.");
  });

  it("can read How it works without signing in", async () => {
    createFakeApi({ jobs: [], viewerKind: null });
    renderApp("/how-it-works");

    expect(await screen.findByRole("heading", { level: 1, name: "How it works" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).toBeNull();
  });

  it("can read Privacy without signing in, linked from the landing page", async () => {
    createFakeApi({ jobs: [], viewerKind: null });
    renderApp("/");
    const link = await screen.findByRole("link", { name: "Privacy" });
    expect(link.getAttribute("href")).toBe("/privacy");
    cleanup();

    createFakeApi({ jobs: [], viewerKind: null });
    renderApp("/privacy");
    expect(await screen.findByRole("heading", { level: 1, name: "Privacy" })).toBeTruthy();
    expect(screen.queryByRole("complementary", { name: "Sidebar" })).toBeNull();
  });
});

describe("a Demo Account", () => {
  it("asks before Sign in with Google, because it deletes the demo", async () => {
    createFakeApi({ jobs: [] });
    renderApp("/jobs");
    const strip = await screen.findByRole("region", { name: "Demo Account" });
    await waitFor(() => expect(googleForm(strip)).toBeTruthy());

    const confirm = vi.fn(() => false);
    vi.stubGlobal("confirm", confirm);
    expect(fireEvent.submit(googleForm(strip)!)).toBe(false);
    expect(confirm).toHaveBeenCalledWith("Signing in with Google deletes this demo. Nothing carries over.");

    vi.stubGlobal("confirm", () => true);
    expect(fireEvent.submit(googleForm(strip)!)).toBe(true);
  });

  it("has no Sign in with Google where it's off", async () => {
    createFakeApi({ jobs: [], signInWithGoogle: false });
    renderApp("/jobs");

    const strip = await screen.findByRole("region", { name: "Demo Account" });
    await screen.findByText(/Live/);
    expect(googleForm(strip)).toBeNull();
  });
});

describe("a User", () => {
  it("signs out from Settings and is back on the landing page", async () => {
    const api = createFakeApi({ jobs: [], viewerKind: "real", profile: sampleProfile() });
    renderApp("/settings");

    await userEvent.click(await screen.findByRole("button", { name: "Sign out" }));

    expect(await screen.findByRole("button", { name: /Try the demo/ })).toBeTruthy();
    expect(api.writes).toContainEqual({ method: "POST", path: "/api/sign-out", body: undefined });
  });

  it("deletes their account from Settings once they confirm, and is back on the landing page", async () => {
    const api = createFakeApi({ jobs: [], viewerKind: "real", profile: sampleProfile() });
    const isDeleted = () => api.writes.some((w) => w.method === "DELETE" && w.path === "/api/account");
    renderApp("/settings");

    await userEvent.click(await screen.findByRole("button", { name: "Delete account" }));
    const dialog = await screen.findByRole("dialog", { name: "Delete your account?" });
    expect(dialog.textContent).toContain("You can't undo it");
    await userEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    expect(isDeleted()).toBe(false);

    await userEvent.click(screen.getByRole("button", { name: "Delete account" }));
    const again = await screen.findByRole("dialog", { name: "Delete your account?" });
    await userEvent.click(within(again).getByRole("button", { name: "Delete account" }));

    expect(await screen.findByRole("button", { name: /Try the demo/ })).toBeTruthy();
    expect(isDeleted()).toBe(true);
  });
});
