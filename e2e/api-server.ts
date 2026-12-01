// Starts the API on a throwaway, migrated database for end-to-end tests,
// and drops that database when Playwright stops the server.
import { createApp } from "@ardua/api";
import { createLogger, systemClock } from "@ardua/core";
import { createTestDatabase } from "@ardua/core/testing";

const testDb = await createTestDatabase();
const port = Number(process.env.API_PORT ?? 3100);
const logger = createLogger();
const server = createApp({ db: testDb.db, clock: systemClock, logger }).listen(port, () =>
  logger.info("e2e_api_listening", { port }),
);

async function shutdown() {
  server.close();
  await testDb.destroy();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
