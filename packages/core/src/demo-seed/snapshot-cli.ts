// `npm run demo:snapshot`: fetches real company boards into a throwaway database, scores the newest
// Job Listings a junior developer might apply for with the real Anthropic API, and writes the ones
// with a Match to real-job-listings.json for the demo. It spends real money (about 10 cents). Not for CI.
import { writeFile } from "node:fs/promises";
import { setTimeout as wait } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { anthropicFromEnv } from "../ai-gateway.ts";
import { systemClock } from "../clock.ts";
import { aiUsage } from "../db/schema.ts";
import { loadLocalEnv } from "../env.ts";
import { SEED_COMPANIES } from "../fetching/watched-companies.ts";
import { createLogger } from "../log.ts";
import { createTestDatabase } from "../testing/database.ts";
import { takeDemoSnapshot } from "./snapshot.ts";

const COUNT = 24;
const OUT = fileURLToPath(new URL("./real-job-listings.json", import.meta.url));

loadLocalEnv();
const clients = anthropicFromEnv();
if (!clients) {
  console.error(
    "demo:snapshot calls the real Anthropic API, so it needs ANTHROPIC_API_KEY. Set it in .env and run it again.",
  );
  process.exit(1);
}

// Every company the app watches has a known domain, for the logos.
const companies = SEED_COMPANIES.map(([provider, board, companyName, companyDomain]) => ({
  provider,
  board,
  companyName,
  companyDomain,
}));
const scratch = await createTestDatabase("ardua_scratch");
try {
  const listings = await takeDemoSnapshot({
    db: scratch.db,
    clients,
    clock: systemClock,
    fetcher: fetch,
    wait: (ms) => wait(ms),
    logger: createLogger(() => {}),
    print: console.log,
    companies,
    count: COUNT,
  });
  await writeFile(OUT, `${JSON.stringify(listings, null, 2)}\n`);
  const calls = await scratch.db.select().from(aiUsage);
  // As the spending limits count it: a call that never ran costs nothing.
  const cost = calls.reduce(
    (sum, c) => sum + (c.status === "released" ? 0 : (c.actualCostMicroUsd ?? c.reservedCostMicroUsd)),
    0,
  );
  console.log(`Wrote ${listings.length} Job Listings to ${OUT}`);
  console.log(`Cost: $${(cost / 1_000_000).toFixed(4)} for ${calls.length} calls`);
  if (listings.length < COUNT) process.exitCode = 1;
} finally {
  await scratch.destroy();
}
