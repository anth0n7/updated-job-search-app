import {
  claimDemoCreation,
  copyDemoSeed,
  createLogger,
  deleteAccount,
  getJobDetails,
  listJobsFeed,
  liveMatchesLeft,
  resetDemoAccount,
  type Clock,
  type Database,
  type Logger,
  type Viewer,
} from "@ardua/core";
import {
  jobListingsQuery,
  LIVE_MATCHES_PER_DEMO,
  type DemoStatusResponse,
  type StartDemoResponse,
  type ViewerResponse,
} from "@ardua/shared";
import express, { type ErrorRequestHandler, type RequestHandler, type Response } from "express";
import { authenticate, createAuth } from "./auth.ts";
import { clientAddress, createAddressHasher } from "./client-address.ts";

const REFUSALS = {
  signed_out: { error: "Sign in or try the demo" },
  demo_expired: { error: "This demo has ended", code: "demo_expired" },
} as const;

const CREATION_REFUSALS = {
  address_limit: { error: "Too many demos from your network. Try again in an hour.", code: "demo_ip_limit" },
  full: { error: "The demo is full right now. Try again later.", code: "demo_full" },
} as const;

// The account a route behind requireViewer acts for.
function viewerOf(res: Response): Viewer {
  return res.locals.viewer as Viewer;
}

export interface AppDeps {
  db: Database;
  clock: Clock;
  // Signs session cookies (BETTER_AUTH_SECRET).
  authSecret: string;
  logger?: Logger;
}

export function createApp({ db, clock, authSecret, logger = createLogger() }: AppDeps) {
  const auth = createAuth({ db, clock, secret: authSecret });
  const hashAddress = createAddressHasher(authSecret);
  const app = express();
  app.disable("x-powered-by");

  const api = express.Router();

  // Personal routes: refuses requests without a signed-in account or from an expired Demo Account.
  const requireViewer: RequestHandler = async (req, res, next) => {
    const { viewer, refusal } = await authenticate(auth, req.headers, clock.now());
    if (refusal) {
      res.status(401).json(REFUSALS[refusal]);
      return;
    }
    res.locals.viewer = viewer;
    next();
  };

  api.get("/session", async (req, res) => {
    const { viewer } = await authenticate(auth, req.headers, clock.now());
    const body: ViewerResponse = {
      viewer: viewer
        ? {
            name: viewer.name,
            kind: viewer.kind,
            expiresAt: viewer.expiresAt?.toISOString() ?? null,
          }
        : null,
    };
    res.json(body);
  });

  // Try the demo: a new anonymous Demo Account with its own copy of the sample data.
  // A browser already in a live Demo Account resumes it instead.
  api.post("/demo", async (req, res) => {
    const { viewer: current } = await authenticate(auth, req.headers, clock.now());
    if (current?.kind === "demo") {
      const body: StartDemoResponse = { resumed: true, expiresAt: current.expiresAt!.toISOString() };
      res.json(body);
      return;
    }

    const claim = await claimDemoCreation(db, hashAddress(clientAddress(req)), clock.now());
    if (claim !== "allowed") {
      res.status(429).json(CREATION_REFUSALS[claim]);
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

  // Demo-only routes, after requireViewer.
  const requireDemo: RequestHandler = (_req, res, next) => {
    if (viewerOf(res).kind !== "demo") {
      res.status(403).json({ error: "Only for Demo Accounts" });
      return;
    }
    next();
  };

  const sendDemoStatus = async (res: Response) => {
    const viewer = viewerOf(res);
    const body: DemoStatusResponse = {
      expiresAt: viewer.expiresAt!.toISOString(),
      liveMatchesLeft: await liveMatchesLeft(db, viewer.userId),
      liveMatchesPerDemo: LIVE_MATCHES_PER_DEMO,
    };
    res.json(body);
  };

  api.get("/demo", requireViewer, requireDemo, async (_req, res) => {
    await sendDemoStatus(res);
  });

  api.post("/demo/reset", requireViewer, requireDemo, async (_req, res) => {
    await resetDemoAccount(db, viewerOf(res));
    await sendDemoStatus(res);
  });

  api.get("/job-listings", requireViewer, async (req, res) => {
    const query = jobListingsQuery.safeParse(req.query);
    if (!query.success) {
      res.status(400).json({ error: "Invalid query", issues: query.error.issues });
      return;
    }
    res.json(await listJobsFeed(db, viewerOf(res), query.data.tab, clock.now()));
  });

  api.get("/job-listings/:id", requireViewer, async (req, res) => {
    // One path segment, so always a string.
    const details = await getJobDetails(db, viewerOf(res), String(req.params.id));
    if (!details) {
      res.status(404).json({ error: "Job Listing not found" });
      return;
    }
    res.json(details);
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
