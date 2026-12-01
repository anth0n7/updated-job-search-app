import { connectDatabase, createLogger, requireEnv, systemClock } from "@ardua/core";
import { createApp } from "./app.ts";

// One connection pool per function instance, reused across requests.
const { db } = connectDatabase(requireEnv("DATABASE_URL"));

export default createApp({ db, clock: systemClock, logger: createLogger() });
