// `npm run screenshots`: the main views, for pull-request evidence (docs/agents/pr-screenshots.md).
// Saves to screenshots/ (git-ignored), or SCREENSHOT_DIR.
import { expect, test, type Page } from "@playwright/test";
import path from "node:path";

const dir = process.env.SCREENSHOT_DIR ?? "screenshots";
const themes = ["light", "dark"] as const;
const tabs = [
  { slug: "for-you", name: "For you" },
  { slug: "new", name: "New" },
  { slug: "not-for-you", name: "Probably not for you" },
] as const;

// Phones capture just the screen: a full-page capture strands the fixed tab bar mid-page.
async function shoot(page: Page, name: string, fullPage = true) {
  await page.screenshot({ path: path.join(dir, `${name}.png`), fullPage });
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
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("article").first()).toBeVisible();
  for (const theme of themes) {
    await useTheme(page, theme);
    for (const tab of tabs) {
      await page.getByRole("tab", { name: new RegExp(`^${tab.name}`) }).click();
      await expect(page.getByRole("tabpanel", { name: tab.name }).getByRole("article").first()).toBeVisible();
      await shoot(page, `${tab.slug}-${theme}`);
    }
  }

  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/jobs");
  await expect(page.getByRole("tabpanel", { name: "For you" }).getByRole("article").first()).toBeVisible();
  await shoot(page, "for-you-phone", false);
});
