import { cardWithoutApplication, expect, test } from "./fixtures";

// The demo shows the real snapshot (e2e/api-server.ts seeds it as production does), so these name no
// fetched Job Listing. The hand-added ones carrying the special cases are fictional and fixed.

test("Try the demo opens a feed of labelled job cards with logos, and the demo survives a reload", async ({
  page,
}) => {
  await page.goto("/jobs");

  await page.getByRole("button", { name: "Try the demo" }).click();

  const feed = page.getByRole("tabpanel", { name: "For you" });
  const firstCard = feed.getByRole("listitem").first();
  await expect(firstCard).toBeVisible();
  expect(await feed.getByRole("listitem").count()).toBeGreaterThan(5);
  await expect(firstCard).toContainText(/Strong|Good|Possible|Stretch|Unlikely/);
  await expect(feed.getByRole("listitem").filter({ hasText: "Applied" }).first()).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toContainText("Demo Account");

  await page.getByRole("tab", { name: /Probably not for you/ }).click();
  const notForYou = page.getByRole("tabpanel", { name: "Probably not for you" }).getByRole("listitem");
  await expect(notForYou.first()).toBeVisible();
  const count = await notForYou.count();

  await page.reload();
  await expect(notForYou).toHaveCount(count);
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
  expect(await feed.getByRole("listitem").count()).toBeGreaterThan(5);
});

test("a job card opens the details panel, which explains the Match and moves with j / k", async ({
  page,
}) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();

  const feed = page.getByRole("tabpanel", { name: "For you" });
  const cards = feed.getByRole("listitem");
  await expect(cards.nth(1)).toBeVisible();
  const title = async (n: number) => {
    const name = (await cards.nth(n).getByRole("button").first().getAttribute("aria-label"))!;
    return name.slice(0, name.lastIndexOf(" at "));
  };
  const [first, second] = [await title(0), await title(1)];
  await cards.first().getByRole("button").first().click();

  const panel = page.getByRole("complementary", { name: "Job details" });
  await expect(panel.getByRole("heading", { name: first, exact: true })).toBeVisible();
  // The list stays visible beside the panel.
  await expect(cards.first()).toBeVisible();

  await page.keyboard.press("j");
  await expect(panel.getByRole("heading", { name: second, exact: true })).toBeVisible();
  await page.keyboard.press("k");
  await expect(panel.getByRole("heading", { name: first, exact: true })).toBeVisible();

  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
});

test("a Job Listing the sample User added by hand shows the special cases real scoring rarely gives", async ({
  page,
}) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  await page.getByRole("navigation", { name: "Main" }).getByRole("link", { name: "Applications" }).click();

  await page.getByRole("button", { name: "Software Developer at Granite Ridge Consulting" }).click();

  const panel = page.getByRole("complementary", { name: "Job details" });
  await expect(panel.getByRole("heading", { name: "Software Developer" })).toBeVisible();
  await panel.getByRole("tab", { name: /Match/ }).click();
  for (const marker of ["From your Profile", "Couldn't verify", "Check location", "Check this"]) {
    await expect(panel.getByText(marker, { exact: true }).first()).toBeVisible();
  }
  await expect(panel).toContainText("Soft trait · Nice to have · Doesn't count");
});

test("save a job as an Application, then move its Stage", async ({ page }) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();

  const feed = page.getByRole("tabpanel", { name: "For you" });
  await expect(feed.getByRole("listitem").first()).toBeVisible();
  const { card, name } = await cardWithoutApplication(feed);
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
  await expect(applied.getByRole("button", { name, exact: true })).toBeVisible();
});

test("the search bar stays usable beside an open details panel", async ({ page }) => {
  await page.goto("/jobs");
  await page.getByRole("button", { name: "Try the demo" }).click();
  const cards = page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem");
  await cards.first().getByRole("button").first().click();
  await expect(page.getByRole("complementary", { name: "Job details" })).toBeVisible();

  const bar = page.getByRole("search");
  for (const width of [1280, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    const keywords = (await bar.getByRole("textbox", { name: "Keywords" }).boundingBox())!;
    expect(keywords.width).toBeGreaterThan(100);
    const outer = (await bar.boundingBox())!;
    const button = (await bar.getByRole("button", { name: "Search" }).boundingBox())!;
    expect(button.x + button.width).toBeLessThanOrEqual(outer.x + outer.width);
  }
});
