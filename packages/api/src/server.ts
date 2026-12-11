// Local development server. On Vercel the app runs through /api/index.ts instead.
import {
  anthropicFromEnv,
  connectDatabase,
  createLogger,
  loadLocalEnv,
  requireEnv,
  resumeFilesFromEnv,
  systemClock,
} from "@ardua/core";
import { createApp } from "./app.ts";
import { googleFromEnv } from "./auth.ts";

loadLocalEnv();
const logger = createLogger();
const { db } = connectDatabase(requireEnv("DATABASE_URL"));
const port = Number(process.env.API_PORT ?? 3100);

createApp({
  db,
  clock: systemClock,
  authSecret: requireEnv("BETTER_AUTH_SECRET"),
  google: googleFromEnv(),
  anthropic: anthropicFromEnv(),
  resumeFiles: resumeFilesFromEnv(),
  jobSourceFetcher: fetch,
  // This server keeps running anyway.
  runAfter: () => {},
  logger,
}).listen(port, () => {
  logger.info("api_listening", { port });
});
