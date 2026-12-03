// `npm run db:scratch -- <command>`: runs a command against a throwaway database instead of
// .env's shared one. Creates and migrates it on TEST_DATABASE_URL's server, points both
// DATABASE_URL and DATABASE_URL_UNPOOLED at it, runs the command, then drops it.
import { spawn } from "node:child_process";
import { loadLocalEnv } from "../env.ts";
import { createTestDatabase } from "../testing/database.ts";

const [command, ...args] = process.argv.slice(2);
if (!command) {
  console.error(
    "Usage: npm run db:scratch -- <command> [args...]   e.g. npm run db:scratch -- npm run job:hourly",
  );
  process.exit(2);
}

loadLocalEnv(); // for TEST_DATABASE_URL
const scratch = await createTestDatabase("ardua_scratch");
try {
  const child = spawn(command, args, {
    stdio: "inherit",
    env: { ...process.env, DATABASE_URL: scratch.url, DATABASE_URL_UNPOOLED: scratch.url },
  });
  process.exitCode = await new Promise<number>((resolve) => {
    child.on("error", (err) => {
      console.error(err.message);
      resolve(127);
    });
    child.on("exit", (code, signal) => resolve(code ?? (signal ? 1 : 0)));
  });
} finally {
  await scratch.destroy();
}
