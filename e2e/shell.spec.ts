import { expect, test } from "@playwright/test";

test("the shell loads with the Jobs empty state from the API", async ({ page }) => {
  await page.goto("/");

  await expect(page).toHaveURL(/\/jobs$/);
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  await expect(sidebar.getByRole("link", { name: "Jobs" })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Applications" })).toBeVisible();
  await expect(sidebar.getByRole("link", { name: "Profile" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "No Job Listings yet" })).toBeVisible();
});

test("phones get a bottom tab bar instead of the sidebar", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs");

  await expect(page.getByRole("complementary", { name: "Sidebar" })).toBeHidden();
  const tabs = page.getByRole("navigation", { name: "Tabs" });
  await tabs.getByRole("link", { name: "Applications" }).click();
  await expect(page.getByRole("heading", { name: "Applications", level: 1 })).toBeVisible();
});
