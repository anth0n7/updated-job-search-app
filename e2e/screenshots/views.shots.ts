// `npm run screenshots`: the main views, for pull-request evidence (docs/agents/pr-screenshots.md).
// Saves to screenshots/ (git-ignored), or SCREENSHOT_DIR.
import { expect, test, type Locator, type Page } from "@playwright/test";
import path from "node:path";

const dir = process.env.SCREENSHOT_DIR ?? "screenshots";
const themes = ["light", "dark"] as const;
const tabs = [
  { slug: "for-you", name: "For you" },
  { slug: "new", name: "New" },
  { slug: "not-for-you", name: "Probably not for you" },
] as const;

// Layout shots capture the visible screen, as a person sees it: a full-page capture of a long feed
// is too tall to read and strands fixed bars mid-page.
async function shoot(page: Page, name: string) {
  await page.screenshot({ path: path.join(dir, `${name}.png`), animations: "disabled" });
}

// Close-ups capture one element, such as a card or a panel.
async function shootElement(element: Locator, name: string) {
  await element.screenshot({ path: path.join(dir, `${name}.png`), animations: "disabled" });
}

async function useTheme(page: Page, theme: (typeof themes)[number]) {
  await page.evaluate((t) => localStorage.setItem("ardua-theme", t), theme);
  await page.reload();
}

test("main views", async ({ page }) => {
  await page.goto("/jobs");
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(page.getByRole("button", { name: "Try the demo" })).toBeVisible();
    await shoot(page, `signed-out-${theme}`);
  }

  await page.getByRole("button", { name: "Try the demo" }).click();
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  for (const theme of themes) {
    await useTheme(page, theme);
    for (const tab of tabs) {
      await page.getByRole("tab", { name: new RegExp(`^${tab.name}`) }).click();
      await expect(
        page.getByRole("tabpanel", { name: tab.name }).getByRole("listitem").first(),
      ).toBeVisible();
      await shoot(page, `${tab.slug}-${theme}`);
    }
    await shootElement(
      page.getByRole("tabpanel", { name: "Probably not for you" }).getByRole("listitem").first(),
      `job-card-${theme}`,
    );
  }

  await page.getByRole("tab", { name: /^For you/ }).click();
  const panel = page.getByRole("complementary", { name: "Job details" });
  await page.getByRole("button", { name: "Software Developer at Granite Ridge Consulting" }).click();
  for (const theme of themes) {
    await useTheme(page, theme);
    await expect(panel.getByRole("heading", { name: "Software Developer" })).toBeVisible();
    await shoot(page, `job-details-${theme}`);
  }
  await page.keyboard.press("Escape");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs");
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("listitem").first()).toBeVisible();
  await shoot(page, "for-you-phone");
  await page.getByRole("button", { name: "Software Developer at Granite Ridge Consulting" }).click();
  await expect(panel.getByRole("heading", { name: "Software Developer" })).toBeVisible();
  await shoot(page, "job-details-phone");
});
