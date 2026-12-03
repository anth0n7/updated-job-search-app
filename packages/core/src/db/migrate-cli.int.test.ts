import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createTestDatabase, type TestDatabase } from "../testing/database.ts";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("./migrate-cli.ts", import.meta.url));

// Runs `npm run db:migrate`'s script with exactly these database settings.
async function migrate(env: { DATABASE_URL: string; DATABASE_URL_UNPOOLED: string }) {
  try {
    const { stdout } = await run("npx", ["tsx", cli], { env: { ...process.env, ...env } });
    return { code: 0, output: stdout };
  } catch (err) {
    const e = err as { code: number; stdout: string };
    return { code: e.code, output: e.stdout };
  }
}

let testDb: TestDatabase;
beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

describe("db:migrate", () => {
  it("refuses when the pooled and direct URLs point at different databases", async () => {
    const other = new URL("postgresql://ep-other-123.us-east-1.aws.neon.tech/neondb");
    other.username = "someone";
    other.password = "not-a-real-password";

    const result = await migrate({ DATABASE_URL: testDb.url, DATABASE_URL_UNPOOLED: other.toString() });

    expect(result.code).toBe(1);
    expect(result.output).toContain("migrations_refused");
    expect(result.output).not.toContain("not-a-real-password");
  });

  it("migrates when both point at the same database, and says which", async () => {
    const result = await migrate({ DATABASE_URL: testDb.url, DATABASE_URL_UNPOOLED: testDb.url });

    expect(result.code).toBe(0);
    expect(result.output).toContain("migrations_applied");
    expect(result.output).toContain(new URL(testDb.url).pathname.slice(1));
  });
});
