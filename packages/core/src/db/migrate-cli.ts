// Applies committed SQL migrations to DATABASE_URL. Exits non-zero on failure,
// which is what stops a Vercel production deploy when a migration breaks.
import { createLogger } from "../log.ts";
import { loadLocalEnv, requireEnv } from "../env.ts";
import { connectDatabase } from "./client.ts";
import { runMigrations } from "./migrate.ts";

const logger = createLogger();
loadLocalEnv();
// Neon's pooled URL can break migrations, so prefer the direct one when it's set.
const url = process.env.DATABASE_URL_UNPOOLED || requireEnv("DATABASE_URL");
const { db, close } = connectDatabase(url);
try {
  await runMigrations(db);
  logger.info("migrations_applied");
} catch (err) {
  logger.error("migrations_failed", err);
  process.exitCode = 1;
} finally {
  await close();
}
