import { existsSync } from "node:fs";
import { fileURLToPath } from "node:url";

// Loads the repo-root .env for local runs. On Vercel and in CI the
// environment is already set and no .env file exists.
export function loadLocalEnv(): void {
  const path = fileURLToPath(new URL("../../../.env", import.meta.url));
  if (existsSync(path)) process.loadEnvFile(path);
}

export function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) throw new Error(`Missing environment variable ${name}`);
  return value;
}
