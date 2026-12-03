// Checks that the repo's own lint rules still fire, by linting example code under a
// pretend file path. Nothing on disk is touched, so changing eslint.config.js can't
// quietly switch a rule off.
import { ESLint } from "eslint";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const eslint = new ESLint({ cwd: fileURLToPath(new URL("..", import.meta.url)) });

async function errors(filePath: string, code: string) {
  const [result] = await eslint.lintText(code, { filePath });
  return result!.messages.map((m) => `${m.ruleId}: ${m.message}`);
}

// An import line plus code that uses what it imports, so only the rule under test can complain.
const usingImport = (line: string) =>
  `${line}\nexport const used = ${line
    .match(/\{ (\w+) \}|\* as (\w+)/)!
    .slice(1)
    .join("")};`;

describe("reading Job Listings goes through viewerJobListings", () => {
  it.each([
    ["packages/core/src/new-query.ts", 'import { jobListings } from "./db/schema.ts";'],
    ["packages/core/src/new-query.ts", 'import * as schema from "./db/schema.ts";'],
    ["packages/api/src/new-route.ts", 'import { jobListings } from "@ardua/core/schema";'],
    ["packages/jobs/src/new-job.ts", 'import { jobListings } from "@ardua/core/schema";'],
  ])("refuses the jobListings table in %s: %s", async (file, code) => {
    expect(await errors(file, usingImport(code))).toEqual([
      expect.stringMatching(/^no-restricted-imports: .*viewerJobListings/),
    ]);
  });

  it.each([
    ["packages/core/src/viewer-job-listings.ts", 'import { jobListings } from "./db/schema.ts";'],
    ["packages/core/src/demo-accounts.ts", 'import { jobListings } from "./db/schema.ts";'],
    ["packages/api/src/some.int.test.ts", 'import { jobListings } from "@ardua/core/schema";'],
    ["packages/core/src/new-query.ts", 'import { matches } from "./db/schema.ts";'],
  ])("allows %s: %s", async (file, code) => {
    expect(await errors(file, usingImport(code))).toEqual([]);
  });
});

describe("text people see uses GLOSSARY.md words", () => {
  it("flags an avoided word in on-screen text, with the term to use", async () => {
    expect(
      await errors("packages/web/src/components/New.tsx", "export const A = () => <p>New postings</p>;"),
    ).toEqual([expect.stringMatching(/^ardua\/glossary-words: .*Job Listing/)]);
  });

  it("leaves code names alone", async () => {
    expect(await errors("packages/web/src/components/New.tsx", "export const postingId = 1;")).toEqual([]);
  });
});
