import { randomInt } from "node:crypto";
import { test as base, type Locator } from "@playwright/test";

// Each test (and each retry) comes from its own client address, as the API sees it, so the
// limit of 5 new Demo Accounts per address per hour counts tests separately.
export const test = base.extend<{ signInAsNewUser: () => Promise<void> }>({
  page: async ({ page }, use) => {
    const octet = () => randomInt(1, 255);
    await page.setExtraHTTPHeaders({ "X-Real-IP": `10.${octet()}.${octet()}.${octet()}` });
    await use(page);
  },
  // Signs the browser in as a real User who hasn't set up yet (e2e/api-server.ts makes one).
  signInAsNewUser: async ({ page }, use) => {
    await use(async () => {
      const made = await page.request.post("http://localhost:3100/e2e/user");
      const cookie = (await made.json()) as { name: string; value: string };
      await page.context().addCookies([{ ...cookie, url: "http://localhost:4173" }]);
    });
  },
});

export { expect } from "@playwright/test";

// The demo's real Job Listings change with each snapshot (npm run demo:snapshot), so tests pick cards
// by what they show, never by title.
// A card's text runs together ("2d agoOffer"), so no word boundaries.
const STAGE_ON_CARD = /Saved|Applied|Interviewing|Offer|Rejected|Withdrawn/;

// The first card in a feed tab without an Application, as the button that opens it, with its title
// and company.
export async function cardWithoutApplication(feed: Locator) {
  const item = feed.getByRole("listitem").filter({ hasNotText: STAGE_ON_CARD }).first();
  const name = (await item.getByRole("button").first().getAttribute("aria-label"))!;
  const at = name.lastIndexOf(" at ");
  return {
    card: feed.getByRole("button", { name, exact: true }),
    name,
    title: name.slice(0, at),
    companyName: name.slice(at + 4),
  };
}
