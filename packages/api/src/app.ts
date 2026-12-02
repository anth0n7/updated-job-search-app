import {
  copyDemoSeed,
  createLogger,
  deleteAccount,
  listJobsFeed,
  type Clock,
  type Database,
  type Logger,
} from "@ardua/core";
import { jobListingsQuery, type StartDemoResponse, type ViewerResponse } from "@ardua/shared";
import express, { type ErrorRequestHandler } from "express";
import { createAuth, getViewer } from "./auth.ts";

export interface AppDeps {
  db: Database;
  clock: Clock;
  // Signs session cookies (BETTER_AUTH_SECRET).
  authSecret: string;
  logger?: Logger;
}

export function createApp({ db, clock, authSecret, logger = createLogger() }: AppDeps) {
  const auth = createAuth({ db, clock, secret: authSecret });
  const app = express();
  app.disable("x-powered-by");

  const api = express.Router();

  api.get("/session", async (req, res) => {
    const viewer = await getViewer(auth, req.headers);
    const body: ViewerResponse = {
      viewer: viewer && {
        name: viewer.name,
        kind: viewer.kind,
        expiresAt: viewer.expiresAt?.toISOString() ?? null,
      },
    };
    res.json(body);
  });

  // Try the demo: a new anonymous Demo Account with its own copy of the sample data.
  // A browser already in a live Demo Account resumes it instead.
  api.post("/demo", async (req, res) => {
    const current = await getViewer(auth, req.headers);
    if (current?.kind === "demo" && current.expiresAt && current.expiresAt > clock.now()) {
      const body: StartDemoResponse = { resumed: true, expiresAt: current.expiresAt.toISOString() };
      res.json(body);
      return;
    }

    // No cookie is passed on, so Better Auth always makes a new anonymous user.
    const { headers, response } = await auth.api.signInAnonymous({
      headers: new Headers(),
      returnHeaders: true,
    });
    const user = response.user as typeof response.user & { expiresAt: Date };
    try {
      await copyDemoSeed(db, user.id, clock.now());
    } catch (err) {
      await deleteAccount(db, user.id);
      throw err;
    }
    for (const cookie of headers.getSetCookie()) res.append("Set-Cookie", cookie);
    const body: StartDemoResponse = { resumed: false, expiresAt: new Date(user.expiresAt).toISOString() };
    res.status(201).json(body);
  });

  api.get("/job-listings", async (req, res) => {
    const viewer = await getViewer(auth, req.headers);
    if (!viewer) {
      res.status(401).json({ error: "Sign in or try the demo" });
      return;
    }
    const query = jobListingsQuery.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid query", issues: query.error.issues });
      return;
    }
    res.json(await listJobsFeed(db, viewer, query.data.tab, clock.now()));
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
