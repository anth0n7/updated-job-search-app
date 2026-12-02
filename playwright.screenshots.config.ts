// `npm run screenshots`: captures the main views for pull-request evidence.
// Same servers as the end-to-end tests; see docs/agents/pr-screenshots.md.
import { defineConfig } from "@playwright/test";
import base from "./playwright.config.ts";

export default defineConfig({
  ...base,
  testDir: "./e2e/screenshots",
  testMatch: "*.shots.ts",
  retries: 0,
  reporter: "list",
});
