import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // `npm run test:unit` (CI's checks job) runs every project except integration, so a new project
    // runs in CI without editing the script. Integration needs Postgres and has its own CI job.
    projects: [
      {
        test: {
          name: "unit",
          include: ["packages/*/src/**/*.test.ts", "eslint-rules/**/*.test.ts"],
          exclude: ["**/*.int.test.ts", "**/node_modules/**"],
        },
      },
      {
        // React components, rendered in jsdom with the API stubbed at fetch.
        extends: "./packages/web/vite.config.ts",
        test: {
          name: "web",
          include: ["packages/web/src/**/*.test.tsx"],
          environment: "jsdom",
          setupFiles: ["packages/web/src/testing/setup.ts"],
        },
      },
      {
        test: {
          name: "integration",
          include: ["packages/*/src/**/*.int.test.ts"],
          testTimeout: 20_000,
          // Better Auth warns on every request without it, burying failures in noise.
          env: { BETTER_AUTH_URL: "http://localhost:3100" },
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
