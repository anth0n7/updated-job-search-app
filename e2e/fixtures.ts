import { randomInt } from "node:crypto";
import { test as base } from "@playwright/test";

// Each test (and each retry) comes from its own client address, as the API sees it, so the
// limit of 5 new Demo Accounts per address per hour counts tests separately.
export const test = base.extend({
  page: async ({ page }, use) => {
    const octet = () => randomInt(1, 255);
    await page.setExtraHTTPHeaders({ "X-Real-IP": `10.${octet()}.${octet()}.${octet()}` });
    await use(page);
  },
});

export { expect } from "@playwright/test";
