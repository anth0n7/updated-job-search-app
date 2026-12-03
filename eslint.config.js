import js from "@eslint/js";
import reactHooks from "eslint-plugin-react-hooks";
import globals from "globals";
import tseslint from "typescript-eslint";
import glossaryWords from "./eslint-rules/glossary-words.js";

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
    files: ["packages/web/**/*.{ts,tsx}"],
    languageOptions: { globals: { ...globals.browser } },
    plugins: { "react-hooks": reactHooks, ardua: { rules: { "glossary-words": glossaryWords } } },
    rules: {
      ...reactHooks.configs.recommended.rules,
      // Phrases that may use an avoided word, matched case-sensitively: "Jobs" is the page's name
      // and "job search" is what the whole app is for.
      "ardua/glossary-words": [
        "error",
        { glossary: "GLOSSARY.md", allow: ["Jobs", "Jobs feed", "Job details", "job search"] },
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
