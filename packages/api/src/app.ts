import { createLogger, listJobListings, type Clock, type Database, type Logger } from "@ardua/core";
import { jobListingsQuery, type JobListingsResponse } from "@ardua/shared";
import express, { type ErrorRequestHandler } from "express";

export interface AppDeps {
  db: Database;
  clock: Clock;
  logger?: Logger;
}

export function createApp({ db, logger = createLogger() }: AppDeps) {
  const app = express();
  app.disable("x-powered-by");

  const api = express.Router();

  api.get("/job-listings", async (req, res) => {
    const query = jobListingsQuery.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid query", issues: query.error.issues });
      return;
    }
    const rows = await listJobListings(db);
    const body: JobListingsResponse = {
      jobListings: rows.map((r) => ({ ...r, createdAt: r.createdAt.toISOString() })),
    };
    res.json(body);
  });

  api.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Logs only the method, path (no query string) and a scrubbed error summary.
  const handleError: ErrorRequestHandler = (err, req, res, _next) => {
    logger.error("request_failed", err, { method: req.method, path: req.originalUrl.split("?")[0] });
    res.status(500).json({ error: "Something went wrong" });
  };
  api.use(handleError);

  app.use("/api", api);
  return app;
}
