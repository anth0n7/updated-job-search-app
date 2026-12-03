import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import pg from "pg";
import { describe, expect, it } from "vitest";

const run = promisify(execFile);
const cli = fileURLToPath(new URL("./scratch-cli.ts", import.meta.url));

// Runs `npm run db:scratch -- <command>` and returns its exit code and output.
async function scratch(...command: string[]) {
  try {
    const { stdout } = await run("npx", ["tsx", cli, ...command]);
    return { code: 0, output: stdout };
  } catch (err) {
    const e = err as { code: number; stdout: string };
    return { code: e.code, output: e.stdout };
  }
}

async function databaseExists(name: string): Promise<boolean> {
  const admin = new pg.Client({
    connectionString: process.env.TEST_DATABASE_URL ?? "postgres://localhost:5432/postgres",
  });
  await admin.connect();
  const { rowCount } = await admin.query("select 1 from pg_database where datname = $1", [name]);
  await admin.end();
  return rowCount === 1;
}

const printUrls =
  "console.log(JSON.stringify([process.env.DATABASE_URL, process.env.DATABASE_URL_UNPOOLED]))";

describe("db:scratch", () => {
  it("runs a command with both database URLs on a migrated throwaway database, then drops it", async () => {
    const result = await scratch("node", "-e", printUrls);

    expect(result.code).toBe(0);
    const [pooled, direct] = JSON.parse(result.output.trim().split("\n").at(-1)!) as string[];
    expect(direct).toBe(pooled);
    const name = new URL(pooled!).pathname.slice(1);
    expect(name).toMatch(/^ardua_scratch_/);
    expect(await databaseExists(name)).toBe(false);
  });

  it("exits with the command's exit code", async () => {
    expect((await scratch("node", "-e", "process.exit(3)")).code).toBe(3);
  });
});
