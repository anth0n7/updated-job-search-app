// Applies committed SQL migrations to DATABASE_URL. Exits non-zero on failure,
// which is what stops a Vercel production deploy when a migration breaks.
import { createLogger } from "../log.ts";
import { loadLocalEnv, requireEnv } from "../env.ts";
import { connectDatabase } from "./client.ts";
import { runMigrations } from "./migrate.ts";

// Host (with Neon's "-pooler" suffix removed), port, and database name: equal for a
// pooled URL and the direct URL of the same database.
function databaseIdentity(url: string): string {
  const u = new URL(url);
  const [first = "", ...rest] = u.hostname.split(".");
  const host = [first.replace(/-pooler$/, ""), ...rest].join(".");
  return `${host}:${u.port || "5432"}${u.pathname}`;
}

const logger = createLogger();
loadLocalEnv();
const pooled = requireEnv("DATABASE_URL");
// Neon's pooled URL can break migrations, so prefer the direct one when it's set.
const direct = process.env.DATABASE_URL_UNPOOLED;

// Overriding only DATABASE_URL on the command line leaves DATABASE_URL_UNPOOLED from .env,
// which would quietly migrate a different (shared) database. Refuse instead.
if (direct && databaseIdentity(direct) !== databaseIdentity(pooled)) {
  logger.error("migrations_refused", new Error("DATABASE_URL and DATABASE_URL_UNPOOLED differ"), {
    pooled: databaseIdentity(pooled),
    direct: databaseIdentity(direct),
    fix: "Point both at the same database (set both when overriding one).",
  });
  process.exit(1);
}

const { db, close } = connectDatabase(direct || pooled);
try {
  await runMigrations(db);
  logger.info("migrations_applied", { database: databaseIdentity(pooled) });
} catch (err) {
  logger.error("migrations_failed", err);
  process.exitCode = 1;
} finally {
  await close();
}
