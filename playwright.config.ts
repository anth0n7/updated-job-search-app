import { defineConfig, devices } from "@playwright/test";

const webPort = 4173;

export default defineConfig({
  testDir: "./e2e",
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${webPort}`, trace: "on-first-retry" },
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: [
    {
      command: "node --import tsx e2e/api-server.ts",
      url: "http://localhost:3100/api/job-listings",
      reuseExistingServer: false,
      // SIGTERM (not Playwright's default SIGKILL) lets the server drop its database.
      gracefulShutdown: { signal: "SIGTERM", timeout: 5000 },
    },
    {
      // Serves the production build; `vite preview` proxies /api to the server above.
      command: `npm run build && npm run preview -w @ardua/web -- --port ${webPort} --strictPort`,
      url: `http://localhost:${webPort}`,
      reuseExistingServer: false,
    },
  ],
});
