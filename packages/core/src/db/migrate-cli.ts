// Applies committed SQL migrations to DATABASE_URL. Exits non-zero on failure,
// which is what stops a Vercel production deploy when a migration breaks.
import { createLogger } from "../log.ts";
import { loadLocalEnv, requireEnv } from "../env.ts";
import { connectDatabase } from "./client.ts";
import { runMigrations } from "./migrate.ts";

const logger = createLogger();
loadLocalEnv();
const { db, close } = connectDatabase(requireEnv("DATABASE_URL"));
try {
  await runMigrations(db);
  logger.info("migrations_applied");
} catch (err) {
  logger.error("migrations_failed", err);
  process.exitCode = 1;
} finally {
  await close();
}
