// Local development server. On Vercel the app runs through /api/index.ts instead.
import { connectDatabase, createLogger, loadLocalEnv, requireEnv, systemClock } from "@ardua/core";
import { createApp } from "./app.ts";

loadLocalEnv();
const logger = createLogger();
const { db } = connectDatabase(requireEnv("DATABASE_URL"));
const port = Number(process.env.API_PORT ?? 3100);

createApp({ db, clock: systemClock, authSecret: requireEnv("BETTER_AUTH_SECRET"), logger }).listen(
  port,
  () => {
    logger.info("api_listening", { port });
  },
);
