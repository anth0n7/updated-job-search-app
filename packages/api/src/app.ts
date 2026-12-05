import {
  claimDemoCreation,
  copyDemoSeed,
  createLogger,
  addFoundElsewhere,
  addNote,
  addStageChange,
  deleteAccount,
  deleteApplication,
  deleteNote,
  editNote,
  editStageChange,
  getApplication,
  getJobDetails,
  listJobsFeed,
  listApplications,
  liveMatchesLeft,
  resetDemoAccount,
  saveApplication,
  setResumeSent,
  type EditResult,
  type Clock,
  type Database,
  type Logger,
  type Viewer,
} from "@ardua/core";
import {
  addElsewhereRequest,
  addNoteRequest,
  addStageChangeRequest,
  editNoteRequest,
  editStageChangeRequest,
  jobListingsQuery,
  saveApplicationRequest,
  updateApplicationRequest,
  LIVE_MATCHES_PER_DEMO,
  type ApplicationsResponse,
  type DeleteApplicationResponse,
  type DemoStatusResponse,
  type StartDemoResponse,
  type ViewerResponse,
} from "@ardua/shared";
import type { z } from "zod";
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

const APPLICATION_NOT_FOUND = { error: "Application not found" };

const EDIT_REFUSALS = {
  not_found: { status: 404, body: APPLICATION_NOT_FOUND },
  resume_not_found: { status: 400, body: { error: "Resume not found" } },
  limit: {
    status: 422,
    body: {
      error: "Demo Accounts can't add more of these. Reset the demo to start over.",
      code: "demo_limit",
    },
  },
  future_date: { status: 400, body: { error: "A Stage change can't be dated in the future" } },
} as const;

// Parses a request body, or answers 400 and returns null.
function parse<T>(schema: z.ZodType<T>, body: unknown, res: Response): T | null {
  const result = schema.safeParse(body ?? {});
  if (!result.success) {
    res.status(400).json({ error: "Invalid request", issues: result.error.issues });
    return null;
  }
  return result.data;
}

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
  api.use(express.json({ limit: "64kb" }));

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

  // Applications --------------------------------------------------------------

  // Answers with the Application after an edit, or why the edit was refused.
  const sendEdited = (res: Response, result: EditResult, status = 200) => {
    if (result.ok) res.status(status).json(result.application);
    else res.status(EDIT_REFUSALS[result.refusal].status).json(EDIT_REFUSALS[result.refusal].body);
  };
  const dateOf = (at: string | undefined) => (at ? new Date(at) : undefined);

  api.post("/applications", requireViewer, async (req, res) => {
    const input = parse(saveApplicationRequest, req.body, res);
    if (!input) return;
    const saved = await saveApplication(db, viewerOf(res), input.jobListingId, clock.now());
    if (!saved.ok && saved.refusal === "not_found") {
      res.status(404).json({ error: "Job Listing not found" });
      return;
    }
    sendEdited(res, saved, saved.created ? 201 : 200);
  });

  api.get("/applications", requireViewer, async (_req, res) => {
    const body: ApplicationsResponse = { applications: await listApplications(db, viewerOf(res)) };
    res.json(body);
  });

  api.post("/applications/elsewhere", requireViewer, async (req, res) => {
    const input = parse(addElsewhereRequest, req.body, res);
    if (!input) return;
    sendEdited(res, await addFoundElsewhere(db, viewerOf(res), input, clock.now()), 201);
  });

  api.delete("/applications/:id", requireViewer, async (req, res) => {
    const deleted = await deleteApplication(db, viewerOf(res), String(req.params.id));
    if (!deleted) {
      res.status(404).json(APPLICATION_NOT_FOUND);
      return;
    }
    const body: DeleteApplicationResponse = deleted;
    res.json(body);
  });

  api.get("/applications/:id", requireViewer, async (req, res) => {
    const application = await getApplication(db, viewerOf(res), String(req.params.id));
    if (!application) {
      res.status(404).json(APPLICATION_NOT_FOUND);
      return;
    }
    res.json(application);
  });

  api.post("/applications/:id/stage-changes", requireViewer, async (req, res) => {
    const input = parse(addStageChangeRequest, req.body, res);
    if (!input) return;
    const change = { stage: input.stage, at: dateOf(input.at) };
    sendEdited(res, await addStageChange(db, viewerOf(res), String(req.params.id), change, clock.now()), 201);
  });

  api.patch("/applications/:id/stage-changes/:changeId", requireViewer, async (req, res) => {
    const input = parse(editStageChangeRequest, req.body, res);
    if (!input) return;
    const edit = { stage: input.stage, at: dateOf(input.at) };
    const { id, changeId } = req.params;
    sendEdited(
      res,
      await editStageChange(db, viewerOf(res), String(id), String(changeId), edit, clock.now()),
    );
  });

  api.patch("/applications/:id", requireViewer, async (req, res) => {
    const input = parse(updateApplicationRequest, req.body, res);
    if (!input) return;
    sendEdited(
      res,
      await setResumeSent(db, viewerOf(res), String(req.params.id), input.resumeSentId, clock.now()),
    );
  });

  api.post("/applications/:id/notes", requireViewer, async (req, res) => {
    const input = parse(addNoteRequest, req.body, res);
    if (!input) return;
    const note = { body: input.body, at: dateOf(input.at) };
    sendEdited(res, await addNote(db, viewerOf(res), String(req.params.id), note, clock.now()), 201);
  });

  api.patch("/applications/:id/notes/:noteId", requireViewer, async (req, res) => {
    const input = parse(editNoteRequest, req.body, res);
    if (!input) return;
    const edit = { body: input.body, at: dateOf(input.at) };
    const { id, noteId } = req.params;
    sendEdited(res, await editNote(db, viewerOf(res), String(id), String(noteId), edit, clock.now()));
  });

  api.delete("/applications/:id/notes/:noteId", requireViewer, async (req, res) => {
    const { id, noteId } = req.params;
    sendEdited(res, await deleteNote(db, viewerOf(res), String(id), String(noteId), clock.now()));
  });

  api.use((_req, res) => {
    res.status(404).json({ error: "Not found" });
  });

  // Logs only the method, path (no query string) and a scrubbed error summary.
  const handleError: ErrorRequestHandler = (err, req, res, _next) => {
    // Body parser errors: the client's fault, so no log.
    const bodyError = (err as { type?: string }).type;
    if (bodyError === "entity.parse.failed") {
      res.status(400).json({ error: "Invalid request" });
      return;
    }
    if (bodyError === "entity.too.large") {
      res.status(413).json({ error: "Request too large" });
      return;
    }
    logger.error("request_failed", err, { method: req.method, path: req.originalUrl.split("?")[0] });
    res.status(500).json({ error: "Something went wrong" });
  };
  api.use(handleError);

  app.use("/api", api);
  return app;
}
