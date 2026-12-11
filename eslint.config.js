import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
import declaredDependencies from "./eslint-rules/declared-dependencies.js";
import glossaryWords from "./eslint-rules/glossary-words.js";

// The repo's own lint rules (eslint-rules/, tested in eslint-rules/lint-rules.test.ts).
const ardua = {
  rules: { "declared-dependencies": declaredDependencies, "glossary-words": glossaryWords },
};

// Shared by two blocks below: a later block's no-restricted-imports replaces an earlier one's.
const jobListingsImport = {
  group: ["**/db/schema", "**/db/schema.ts", "@ardua/core/schema"],
  importNames: ["jobListings"],
  message:
    "Read Job Listings through viewerJobListings(db, viewer) in packages/core/src/viewer-job-listings.ts: it applies who may see which and the Demo Account's dates.",
};

// Every AI call goes through the gateway, which checks and records what it costs.
const anthropicImport = {
  group: ["@anthropic-ai/sdk", "@anthropic-ai/sdk/*"],
  message:
    "Call the AI through the gateway in packages/core/src/ai-gateway.ts: it enforces the spending limits.",
};

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      ".vercel/**",
      "private/**",
      "playwright-report/**",
      "test-results/**",
    ],
  },
  js.configs.recommended,
  tseslint.configs.recommended,
  {
    languageOptions: { globals: { ...globals.node } },
    rules: {
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // A shared node_modules lets an undeclared import work locally; this makes each package list it.
    files: ["packages/*/src/**/*.{ts,tsx}"],
    plugins: { ardua },
    rules: { "ardua/declared-dependencies": "error" },
  },
  {
    files: ["packages/web/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks, ardua },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Phrases that may use an avoided word, matched case-sensitively: "Jobs" is the page's name,
      // "job search" is what the whole app is for, "Add a job you found elsewhere" is the action's
      // name in the spec (#14), "Score this job" is its name for a live Match, and "Job title" is the form field people expect.
      "ardua/glossary-words": [
        "error",
        {
          glossary: "GLOSSARY.md",
          allow: [
            "Jobs",
            "Jobs feed",
            "Job details",
            "job search",
            "Add a job you found elsewhere",
            "Job title",
            "Score this job",
            "Hide all jobs from",
          ],
        },
      ],
      // The browser bundle must never reach database or server code.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: [
                "@ardua/core",
                "@ardua/core/*",
                "@ardua/api",
                "@ardua/api/*",
                "@ardua/jobs",
                "@ardua/jobs/*",
              ],
              message: "web may only import @ardua/shared; database and server code stay out of the browser.",
            },
            {
              group: ["drizzle-orm", "drizzle-orm/*", "pg", "express"],
              message: "Server-only package; not allowed in web.",
            },
            {
              group: ["**/core/src/**", "**/api/src/**", "**/jobs/src/**", "**/packages/**"],
              message: "Don't reach into other packages by relative path.",
            },
          ],
        },
      ],
    },
  },
  {
    // Reading the jobListings table directly skips who may see which Job Listing and the
    // Demo Account's shifted dates. Only code that writes Job Listings, and tests checking
    // database state, may import it.
    files: ["packages/{core,api,jobs}/**/*.ts", "e2e/**/*.ts"],
    ignores: [
      "packages/core/src/viewer-job-listings.ts",
      "packages/core/src/demo-accounts.ts",
      "packages/core/src/hand-added-job-listings.ts",
      "packages/core/src/closed-job-listings.ts",
      "packages/core/src/fetching/save-board.ts",
      "packages/core/src/fetching/save-usajobs.ts",
      "packages/core/src/db/schema.ts",
      "**/*.test.ts",
    ],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [jobListingsImport, anthropicImport],
        },
      ],
    },
  },
  {
    // One Tx type, whatever a copy is called.
    files: ["packages/**/*.{ts,tsx}", "e2e/**/*.ts"],
    ignores: ["packages/core/src/db/client.ts"],
    rules: {
      "no-restricted-syntax": [
        "error",
        {
          selector:
            ":matches(TSTypeAliasDeclaration, TSInterfaceDeclaration)[id.name='Tx'], TSIndexedAccessType > TSLiteralType > Literal[value='transaction']",
          message: "Import Tx from packages/core/src/db/client.ts instead of defining a copy.",
        },
      ],
    },
  },
  {
    // The gateway itself, and the fake Anthropic tests give it.
    files: ["packages/core/src/ai-gateway.ts", "packages/core/src/testing/anthropic.ts"],
    rules: { "no-restricted-imports": ["error", { patterns: [jobListingsImport] }] },
  },
  {
    // e2e/fixtures.ts gives each test its own client address, so the limit of 5 new Demo
    // Accounts per address per hour can't fail a growing suite.
    files: ["e2e/**/*.ts"],
    ignores: ["e2e/fixtures.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            {
              name: "@playwright/test",
              importNames: ["test", "expect"],
              message:
                "Import test and expect from e2e/fixtures.ts: it gives each test its own client address.",
            },
          ],
          patterns: [jobListingsImport],
        },
      ],
    },
  },
  {
    files: ["packages/shared/**/*.ts"],
    rules: {
      // shared is bundled into the browser too.
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@ardua/core", "@ardua/core/*", "drizzle-orm", "pg", "node:*"],
              message: "shared must stay browser-safe.",
            },
          ],
        },
      ],
    },
  },
);
