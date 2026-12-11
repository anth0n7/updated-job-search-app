import {
  anthropicFromEnv,
  connectDatabase,
  createLogger,
  requireEnv,
  resumeFilesFromEnv,
  systemClock,
} from "@ardua/core";
import { attachDatabasePool, waitUntil } from "@vercel/functions";
import { createApp } from "./app.ts";
import { googleFromEnv } from "./auth.ts";

// One pool per function instance (Neon's pooled URL), reused across requests.
// attachDatabasePool closes idle connections before Vercel suspends the instance.
const { db, pool } = connectDatabase(requireEnv("DATABASE_URL"));
attachDatabasePool(pool);

const logger = createLogger();
const google = googleFromEnv();
if (!google && process.env.VERCEL_ENV === "production") logger.warn("google_sign_in_not_configured");
const anthropic = anthropicFromEnv();
if (!anthropic && process.env.VERCEL_ENV === "production") logger.warn("ai_scoring_not_configured");
const resumeFiles = resumeFilesFromEnv();
if (!resumeFiles && process.env.VERCEL_ENV === "production") logger.warn("resume_files_not_configured");

export default createApp({
  db,
  clock: systemClock,
  authSecret: requireEnv("BETTER_AUTH_SECRET"),
  google,
  anthropic,
  resumeFiles,
  jobSourceFetcher: fetch,
  runAfter: waitUntil,
  logger,
});
