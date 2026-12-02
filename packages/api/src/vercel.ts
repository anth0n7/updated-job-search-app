import { connectDatabase, createLogger, requireEnv, systemClock } from "@ardua/core";
import { attachDatabasePool } from "@vercel/functions";
import { createApp } from "./app.ts";

// One pool per function instance (Neon's pooled URL), reused across requests.
// attachDatabasePool closes idle connections before Vercel suspends the instance.
const { db, pool } = connectDatabase(requireEnv("DATABASE_URL"));
attachDatabasePool(pool);

export default createApp({
  db,
  clock: systemClock,
  authSecret: requireEnv("BETTER_AUTH_SECRET"),
  logger: createLogger(),
});
