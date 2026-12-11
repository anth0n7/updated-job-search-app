import { execFile } from "node:child_process";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runAccountsCommand } from "./accounts-command.ts";
import { jobListings, jobListingSources, users, watchedCompanies } from "./db/schema.ts";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
} from "./testing/index.ts";

let testDb: TestDatabase;
beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

// `npm run accounts -- <args>` against the test database, run here: starting the command takes
// seconds each time, so only the last test starts it for real.
async function accounts(...args: string[]) {
  const lines: string[] = [];
  const error = await runAccountsCommand(testDb.db, args, (line) => lines.push(line));
  return { code: error ? 1 : 0, output: [...lines, error ?? ""].join("\n") };
}

describe("npm run accounts", () => {
  it("adds, lists, and removes invites", async () => {
    expect((await accounts("invite", "Friend@Example.com")).code).toBe(0);
    expect((await accounts("invite", "family@example.com")).code).toBe(0);

    const listed = await accounts("invites");
    expect(listed.output).toContain("friend@example.com  not used");
    expect(listed.output).toContain("family@example.com  not used");

    expect((await accounts("uninvite", "friend@example.com")).code).toBe(0);
    expect((await accounts("invites")).output).not.toContain("friend@example.com");
  });

  it("disables and enables an account by email", async () => {
    await createUserWithSession(testDb.db, createFakeClock(new Date()), { email: "someone@example.com" });

    expect(await accounts("disable", "someone@example.com")).toMatchObject({ code: 0 });
    expect(await accounts("enable", "someone@example.com")).toMatchObject({ code: 0 });
  });

  it("sets an account's monthly AI limit, and makes one the owner with the owner's limit", async () => {
    await createUserWithSession(testDb.db, createFakeClock(new Date()), { email: "me@example.com" });
    const account = async () => {
      const rows = await testDb.db.select().from(users).where(eq(users.email, "me@example.com"));
      return rows.map((u) => [u.isOwner, u.monthlyAiLimitMicroUsd]);
    };
    expect(await account()).toEqual([[false, 1_000_000]]);

    expect((await accounts("ai-limit", "Me@example.com", "2.50")).code).toBe(0);
    expect(await account()).toEqual([[false, 2_500_000]]);

    expect((await accounts("owner", "me@example.com")).code).toBe(0);
    expect(await account()).toEqual([[true, 3_000_000]]);

    // Not amounts, or more than the whole app may spend.
    for (const bad of ["lots", "-1", "6"]) {
      expect((await accounts("ai-limit", "me@example.com", bad)).code).toBe(1);
    }
    expect((await accounts("ai-limit", "me@example.com")).code).toBe(1);
    expect(await account()).toEqual([[true, 3_000_000]]);
  });

  it("lists the Watched Companies Users added, and stops watching one", async () => {
    const { userId } = await createUserWithSession(testDb.db, createFakeClock(new Date()), {
      email: "adder@example.com",
    });
    const provider = "lever" as const;
    await testDb.db.insert(watchedCompanies).values([
      { provider, board: "acme", companyName: "Acme", addedByUserId: userId, addedAt: new Date() },
      { provider, board: "seeded", companyName: "Seeded" },
    ]);
    const added = await testDb.db
      .insert(jobListings)
      .values({ kind: "fetched", title: "Welder", companyName: "Acme" })
      .returning();
    await testDb.db.insert(jobListingSources).values({
      jobListingId: added[0]!.id,
      provider,
      board: "acme",
      externalId: "1",
      url: "https://jobs.example.test/1",
      firstSeenAt: new Date(),
      lastSeenAt: new Date(),
    });

    const { output } = await accounts("companies");
    expect(output).toContain("lever/acme  Acme  added by adder@example.com");
    expect(output).not.toContain("seeded");

    expect((await accounts("remove-company", "lever/acme")).output).toContain("1 Job Listings closed");
    expect((await accounts("companies")).output).not.toContain("lever/acme");
    const closed = await testDb.db.select().from(jobListings).where(eq(jobListings.id, added[0]!.id));
    expect(closed[0]!.closedAt).not.toBeNull();
    expect((await accounts("remove-company", "lever/nobody")).code).toBe(1);
  });

  it("fails on an unknown account or command", async () => {
    expect((await accounts("disable", "nobody@example.com")).code).toBe(1);
    expect((await accounts("frobnicate")).code).toBe(1);
  });

  it("runs as npm run accounts, on DATABASE_URL", async () => {
    const cli = fileURLToPath(new URL("./accounts-cli.ts", import.meta.url));
    const env = { ...process.env, DATABASE_URL: testDb.url, DATABASE_URL_UNPOOLED: testDb.url };
    const { stdout } = await promisify(execFile)("npx", ["tsx", cli, "invite", "cli@example.com"], { env });
    expect(stdout).toContain("Invited cli@example.com");
    expect((await accounts("invites")).output).toContain("cli@example.com  not used");
    await expect(promisify(execFile)("npx", ["tsx", cli, "frobnicate"], { env })).rejects.toMatchObject({
      code: 1,
      stderr: expect.stringContaining("Usage: npm run accounts"),
    });
  });
});
