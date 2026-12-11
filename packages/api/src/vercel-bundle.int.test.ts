// Runs the built Vercel function the way Vercel does: plain Node with no TypeScript
// loader, so an import that only resolves through tsx or type stripping fails here.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  createTestDatabase,
  createUserWithSession,
  readFixture,
  SCANNED_RESUME,
  type TestDatabase,
} from "@ardua/core/testing";
import { systemClock } from "@ardua/core";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { sessionCookieFor, TEST_AUTH_SECRET } from "./testing.ts";

const repoRoot = fileURLToPath(new URL("../../..", import.meta.url));
const serveBundle = `
import app from "./api/index.js";
const server = app.listen(0, () => console.log("PORT " + server.address().port));
`;

let testDb: TestDatabase;
let child: ChildProcess;
let baseUrl: string;

function startBundle(databaseUrl: string): Promise<string> {
  child = spawn(
    process.execPath,
    ["--no-experimental-strip-types", "--input-type=module", "--eval", serveBundle],
    {
      cwd: repoRoot,
      env: {
        ...process.env,
        DATABASE_URL: databaseUrl,
        BETTER_AUTH_SECRET: TEST_AUTH_SECRET,
        BLOB_READ_WRITE_TOKEN: "",
      },
    },
  );
  return new Promise((resolve, reject) => {
    let stderr = "";
    child.stderr?.on("data", (chunk: Buffer) => (stderr += chunk.toString()));
    child.stdout?.on("data", (chunk: Buffer) => {
      const port = /PORT (\d+)/.exec(chunk.toString())?.[1];
      if (port) resolve(`http://127.0.0.1:${port}`);
    });
    child.on("exit", (code) => reject(new Error(`bundle exited with ${code}:\n${stderr}`)));
  });
}

beforeAll(async () => {
  execFileSync(process.execPath, ["scripts/bundle-api.mjs"], { cwd: repoRoot });
  testDb = await createTestDatabase();
  baseUrl = await startBundle(testDb.url);
});
afterAll(async () => {
  child?.kill();
  await testDb?.destroy();
});

describe("the bundled Vercel function (api/index.js)", () => {
  it("creates a Demo Account and serves its Jobs feed from Postgres", async () => {
    const demo = await fetch(`${baseUrl}/api/demo`, { method: "POST" });
    expect(demo.status).toBe(201);
    const cookie = demo.headers
      .getSetCookie()
      .map((c) => c.split(";")[0])
      .join("; ");

    const res = await fetch(`${baseUrl}/api/job-listings`, { headers: { cookie } });

    expect(res.status).toBe(200);
    expect(((await res.json()) as { jobListings: unknown[] }).jobListings.length).toBeGreaterThan(20);
  });

  // Reading a file takes a worker, bundled on its own.
  it.each([
    // It was read; there's just nowhere to keep it.
    ["nurse.pdf", 503],
    ["welder.docx", 503],
    [SCANNED_RESUME, 422],
  ])("reads an uploaded Resume: %s", async (file, status) => {
    const { sessionToken } = await createUserWithSession(testDb.db, systemClock);
    const res = await fetch(`${baseUrl}/api/resumes/file`, {
      method: "POST",
      headers: { cookie: sessionCookieFor(sessionToken), "Content-Type": "application/octet-stream" },
      body: new Uint8Array(readFixture(file)),
    });
    expect(res.status).toBe(status);
  });
});
