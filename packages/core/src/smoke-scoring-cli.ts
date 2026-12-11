// `npm run smoke:scoring`: scores one sample Job Listing with the real Anthropic API, which every
// test fakes, on a throwaway database. It spends real money (well under a cent). Not for CI.
import { anthropicFromEnv } from "./ai-gateway.ts";
import { systemClock } from "./clock.ts";
import { loadLocalEnv } from "./env.ts";
import { createLogger } from "./log.ts";
import { smokeScoring } from "./smoke-scoring.ts";
import { createTestDatabase } from "./testing/database.ts";

loadLocalEnv();
const clients = anthropicFromEnv();
if (!clients) {
  console.error(
    "smoke:scoring calls the real Anthropic API, so it needs ANTHROPIC_API_KEY. Set it in .env and run it again.",
  );
  process.exit(1);
}

const scratch = await createTestDatabase("ardua_scratch");
try {
  const scored = await smokeScoring({
    db: scratch.db,
    clients,
    clock: systemClock,
    logger: createLogger(),
    print: console.log,
  });
  if (!scored) process.exitCode = 1;
} finally {
  await scratch.destroy();
}
