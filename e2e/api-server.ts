// Starts the API on a throwaway, migrated database for end-to-end tests,
// and drops that database when Playwright stops the server.
import { createApp } from "@ardua/api";
import { createLogger, systemClock, type AnthropicClient } from "@ardua/core";
import {
  createFakeAnthropic,
  createFakeResumeFiles,
  createTestDatabase,
  createUserWithSession,
} from "@ardua/core/testing";
import express from "express";
import { sessionCookieFor, TEST_AUTH_SECRET } from "../packages/api/src/testing.ts";
import { NURSE_READ } from "./resume-reading.ts";

const testDb = await createTestDatabase();
const port = Number(process.env.API_PORT ?? 3100);
// Logs each failed request's actual cause, which production logs leave out.
const logger = createLogger(undefined, { codedErrorMessages: true });

// The AI can read a Resume, always as the fictional nurse's. Anything else it's asked is refused as
// though there were no credits, so scoring shows as paused.
const anthropic = createFakeAnthropic();
const client: AnthropicClient = {
  ...anthropic.clients.real,
  createMessage: (params) => {
    const aboutResume = JSON.stringify(params.messages).includes("<resume>");
    anthropic.script(aboutResume ? { answer: NURSE_READ } : { status: 402 });
    return anthropic.clients.real.createMessage(params);
  },
};

const app = express();
// A new User, signed in, for a test to act as. Only this server has this: no login shortcut is deployed.
app.post("/e2e/user", async (_req, res) => {
  const { sessionToken } = await createUserWithSession(testDb.db, systemClock, { name: "Maria Delgado" });
  const [name, value] = sessionCookieFor(sessionToken).split("=");
  res.json({ name, value });
});
app.use(
  createApp({
    db: testDb.db,
    clock: systemClock,
    // A throwaway secret: this server only ever holds a throwaway database.
    authSecret: TEST_AUTH_SECRET,
    anthropic: { real: client, demo: client },
    resumeFiles: createFakeResumeFiles(),
    logger,
  }),
);
const server = app.listen(port, () => logger.info("e2e_api_listening", { port }));

async function shutdown() {
  server.close();
  await testDb.destroy();
  process.exit(0);
}
process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
