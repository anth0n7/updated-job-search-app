import { expect, test } from "@playwright/test";

test("Try the demo opens a feed of labelled job cards, and the demo survives a reload", async ({ page }) => {
  await page.goto("/jobs");

  await page.getByRole("button", { name: "Try the demo" }).click();

  const feed = page.getByRole("tabpanel", { name: "For you" });
  const firstCard = feed.getByRole("article").first();
  await expect(firstCard).toBeVisible();
  expect(await feed.getByRole("article").count()).toBeGreaterThan(20);
  await expect(firstCard).toContainText("Strong");
  await expect(
    feed.getByRole("article", { name: "Junior Software Engineer at Brightline Health" }),
  ).toContainText("Applied");
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toContainText("Demo Account");

  await page.getByRole("tab", { name: /Probably not for you/ }).click();
  await expect(page.getByRole("tabpanel", { name: "Probably not for you" }).getByRole("article")).toHaveCount(
    3,
  );

  await page.reload();
  await expect(page.getByRole("tabpanel", { name: "Probably not for you" }).getByRole("article")).toHaveCount(
    3,
  );
  await expect(page.getByRole("button", { name: "Try the demo" })).toBeHidden();
});
