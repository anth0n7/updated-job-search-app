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

  it.each([
    ["a constant", 'export const WARNING = "The job is deleted with it.";'],
    ["a function argument", 'export const ask = () => window.confirm("Delete this job?");'],
    ["a ternary in JSX", 'export const A = ({ n }: { n: number }) => <p>{n ? "Saved" : "No jobs yet"}</p>;'],
    ["a template string", "export const A = (n: number) => `Showing ${n} postings`;"],
  ])("flags an avoided word in sentence-like text held in %s", async (_where, code) => {
    expect(await errors("packages/web/src/components/New.tsx", code)).toEqual([
      expect.stringMatching(/^ardua\/glossary-words: .*Job Listing/),
    ]);
  });

  it("leaves code names alone", async () => {
    expect(await errors("packages/web/src/components/New.tsx", "export const postingId = 1;")).toEqual([]);
  });

  it.each([
    ["a route path", 'export const path = "/jobs/posting";'],
    ["an import path", 'import { postings } from "./postings.ts";\nexport const used = postings;'],
    ["a lowercase key", 'export const key = ["job", "postings"];'],
    ["a class name", 'export const A = () => <p className="job Posting">Saved</p>;'],
    [
      "a test name",
      'it("Save on a job card saves it", () => {});\ndescribe.each([])("Jobs and postings", () => {});',
    ],
  ])("leaves strings that aren't sentences alone: %s", async (_what, code) => {
    expect(await errors("packages/web/src/components/New.tsx", code)).toEqual([]);
  });
});

describe("the transaction type is imported, not copied", () => {
  const copied = 'Parameters<Parameters<Database["transaction"]>[0]>[0];';
  const imported = 'import type { Database } from "./db/client.ts";';

  it.each([
    ["under another name", `${imported}\nexport type Transaction = ${copied}`],
    ["in a parameter", `${imported}\nexport const f = (tx: ${copied.slice(0, -1)}) => tx;`],
    ["called Tx, however it is made", `${imported}\nexport type Tx = Pick<Database, "select">;`],
    ["made as an interface", "export interface Tx { id: string }"],
  ])("refuses a copy: %s", async (_how, code) => {
    expect(await errors("packages/core/src/new.ts", code)).toEqual([
      expect.stringMatching(/^no-restricted-syntax: Import Tx from/),
    ]);
  });

  it.each([
    [
      "packages/core/src/new.ts",
      'import type { Tx } from "./db/client.ts";\nexport const f = (tx: Tx) => tx;',
    ],
    [
      "packages/core/src/db/client.ts",
      `type Database = { transaction: (f: (tx: string) => void) => void };\nexport type Tx = ${copied}`,
    ],
  ])("allows %s: %s", async (file, code) => {
    expect(await errors(file, code)).toEqual([]);
  });
});

describe("each package declares the packages it imports", () => {
  it.each([
    ["packages/core/src/new.ts", 'import { Router } from "express";'],
    ["packages/web/src/new.ts", 'import * as z from "zod/mini";'],
    ["packages/api/src/new.ts", 'import { useState } from "react";'],
  ])("refuses an import its own package.json doesn't list, in %s: %s", async (file, code) => {
    expect(await errors(file, usingImport(code))).toEqual([
      expect.stringMatching(/^ardua\/declared-dependencies: .*package\.json/),
    ]);
  });

  it.each([
    ["packages/api/src/new.ts", 'import { z } from "zod";'],
    ["packages/api/src/new.ts", 'import { shared } from "@ardua/shared";'],
    ["packages/api/src/new.ts", 'import { join } from "node:path";'],
    ["packages/core/src/new.ts", 'import { helper } from "./helper.ts";'],
    ["packages/web/src/new.tsx", 'import { cn } from "@/lib/utils";'],
    ["packages/api/src/new.test.ts", 'import { expect } from "vitest";'],
  ])("allows %s: %s", async (file, code) => {
    expect(await errors(file, usingImport(code))).toEqual([]);
  });
});
