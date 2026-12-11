import { randomInt } from "node:crypto";
import { test as base } from "@playwright/test";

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
