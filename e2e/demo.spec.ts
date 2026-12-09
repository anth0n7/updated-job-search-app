import { expect, test } from "./fixtures";

test("Try the demo opens a feed of labelled job cards, and the demo survives a reload", async ({ page }) => {
  await page.goto("/jobs");

  await page.getByRole("button", { name: "Try the demo" }).click();

  const feed = page.getByRole("tabpanel", { name: "For you" });
  const firstCard = feed.getByRole("listitem").first();
  await expect(firstCard).toBeVisible();
  expect(await feed.getByRole("listitem").count()).toBeGreaterThan(20);
  await expect(firstCard).toContainText("Strong");
  await expect(
    feed.getByRole("button", { name: "Junior Software Engineer at Brightline Health" }),
  ).toContainText("Applied");
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toContainText("Demo Account");

  await page.getByRole("tab", { name: /Probably not for you/ }).click();
  await expect(
    page.getByRole("tabpanel", { name: "Probably not for you" }).getByRole("listitem"),
  ).toHaveCount(3);

  await page.reload();
  await expect(
    page.getByRole("tabpanel", { name: "Probably not for you" }).getByRole("listitem"),
  ).toHaveCount(3);
  await expect(page.getByRole("button", { name: "Try the demo" })).toBeHidden();
});

test("the demo strip shows what's left, and Reset demo brings back fresh sample data", async ({ page }) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();

  const strip = page.getByRole("region", { name: "Demo Account" });
  await expect(strip).toContainText(/Deleted in 2[34]h \d+m/);
  await expect(strip).toContainText("Live Matches left 5 of 5");
  // End-to-end runs have no Google client, like pull-request previews.
  await expect(strip.getByRole("button", { name: "Sign in with Google" })).toBeHidden();

  page.once("dialog", (dialog) => void dialog.accept());
  await strip.getByRole("button", { name: "Reset demo" }).click();

  await expect(strip.getByRole("button", { name: "Reset demo" })).toBeEnabled();
  await expect(strip).toContainText("Live Matches left 5 of 5");
  const feed = page.getByRole("tabpanel", { name: "For you" });
  expect(await feed.getByRole("listitem").count()).toBeGreaterThan(20);
});

test("a job card opens the details panel, which explains the Match and moves with j / k", async ({
  page,
}) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();

  const feed = page.getByRole("tabpanel", { name: "For you" });
  await feed.getByRole("button", { name: "Software Developer at Granite Ridge Consulting" }).click();

  const panel = page.getByRole("complementary", { name: "Job details" });
  await expect(panel.getByRole("heading", { name: "Software Developer" })).toBeVisible();
  for (const marker of ["From your Profile", "Couldn't verify", "Check location", "Check this"]) {
    await expect(panel.getByText(marker, { exact: true }).first()).toBeVisible();
  }
  await expect(panel).toContainText("Soft trait · Nice to have · Doesn't count");
  // The list stays visible beside the panel.
  await expect(feed.getByRole("listitem").first()).toBeVisible();

  await page.keyboard.press("k");
  await expect(panel.getByRole("heading", { name: "Web Developer" })).toBeVisible();
  await page.keyboard.press("j");
  await expect(panel.getByRole("heading", { name: "Software Developer" })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("save a job as an Application, then move its Stage", async ({ page }) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();

  const feed = page.getByRole("tabpanel", { name: "For you" });
  const card = feed.getByRole("button", { name: "Junior Mobile Developer at Bluegill Apps" });
  await card.hover();
  await card.getByRole("button", { name: "Save" }).click();
  await expect(card).toContainText("Saved");

  await card.click();
  const panel = page.getByRole("complementary", { name: "Job details" });
  await panel.getByRole("button", { name: /Application · Saved/ }).click();
  await panel.getByRole("combobox", { name: "Stage" }).selectOption("applied");
  await expect(panel.getByRole("list", { name: "Timeline" })).toContainText("Moved to Applied");
  await expect(card).toContainText("Applied");

  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Applications" }).click();
  const applied = page.getByRole("region", { name: "Applied" });
  await expect(
    applied.getByRole("button", { name: "Junior Mobile Developer at Bluegill Apps" }),
  ).toBeVisible();
});
