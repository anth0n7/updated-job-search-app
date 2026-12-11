import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "./log.ts";
import { smokeScoring } from "./smoke-scoring.ts";
import {
  createFakeAnthropic,
  createFakeClock,
  createTestDatabase,
  type ScriptedReply,
  type TestDatabase,
} from "./testing/index.ts";

let testDb: TestDatabase;
beforeEach(async () => {
  testDb = await createTestDatabase();
});
afterEach(async () => {
  await testDb.destroy();
});

async function smoke(...replies: ScriptedReply[]) {
  const anthropic = createFakeAnthropic();
  anthropic.script(...replies);
  const lines: string[] = [];
  const scored = await smokeScoring({
    db: testDb.db,
    clients: anthropic.clients,
    clock: createFakeClock(new Date("2026-12-01T12:00:00Z")),
    logger: createLogger(() => {}),
    print: (line) => lines.push(line),
  });
  return { scored, output: lines.join("\n") };
}

describe("smoke:scoring", () => {
  it("prints the checklist, the label and the cost", async () => {
    const { scored, output } = await smoke({
      answer: {
        work: "target",
        location: "ok",
        locationQuote: "",
        contradictory: false,
        summary: "You have the React they ask for.",
        requirements: [
          {
            listingQuote: "Comfort building user interfaces in TypeScript and React",
            kind: "skill",
            mustHave: true,
            yearsRequired: null,
            yearsShown: null,
            evidenceQuote: "Built internal dashboards in TypeScript and React",
            verdict: "met",
          },
        ],
      },
    });

    expect(scored).toBe(true);
    expect(output).toContain('"summary": "You have the React they ask for."');
    expect(output).toMatch(/^Label: \w+$/m);
    // The fake's 3,000 input tokens at $0.10 a million and 1,000 output tokens at $0.50.
    expect(output).toMatch(/^Cost: \$0\.000800$/m);
  });

  it("says when it wasn't scored", async () => {
    const { scored, output } = await smoke({ status: 401 });

    expect(scored).toBe(false);
    expect(output).toMatch(/^Not scored: paused$/m);
    expect(output).toMatch(/^Cost: \$0\.000000$/m);
  });

  it("stops with a clear message without an Anthropic key", async () => {
    const cli = fileURLToPath(new URL("./smoke-scoring-cli.ts", import.meta.url));
    // Empty rather than unset, so that a key in .env isn't used.
    const env = { ...process.env, ANTHROPIC_API_KEY: "" };

    await expect(promisify(execFile)("npx", ["tsx", cli], { env })).rejects.toMatchObject({
      code: 1,
      stdout: "",
      stderr: expect.stringContaining("needs ANTHROPIC_API_KEY"),
    });
  });
});
