import { expect, test } from "./fixtures";

test("a signed-out visitor sees the landing page, and the demo opens the app", async ({ page }) => {
  await page.goto("/");

  await expect(
    page.getByRole("heading", { level: 1, name: "Find the roles you'd actually get." }),
  ).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toBeHidden();
  // End-to-end runs have no Google client, like pull-request previews.
  await expect(page.getByRole("button", { name: "Sign in with Google" })).toBeHidden();

  await page.getByRole("button", { name: "Try the demo" }).click();

  await expect(page).toHaveURL(/\/jobs$/);
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar.getByRole("link", { name: "Jobs" })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Applications" })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Profile" })).toBeVisible();
});

test("phones get a bottom tab bar instead of the sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();

  await expect(page.getByRole("navigation", { name: "Tabs" })).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toBeHidden();
  const tabs = page.getByRole("navigation", { name: "Tabs" });
  await tabs.getByRole("link", { name: "Applications" }).click();
  await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();
});
