import { describe, expect, it } from "vitest";
import { DrizzleQueryError } from "drizzle-orm";
import { createLogger } from "./log.ts";

function capture() {
  const lines: string[] = [];
  const logger = createLogger((line) => lines.push(line));
  return { logger, last: () => JSON.parse(lines.at(-1) ?? "null") };
}

describe("logger", () => {
  it("writes the event and safe fields as one JSON line", () => {
    const { logger, last } = capture();

    logger.info("fetch_run_finished", { boards: 12, ok: true, source: "greenhouse" });

    expect(last()).toMatchObject({
      level: "info",
      event: "fetch_run_finished",
      boards: 12,
      ok: true,
      source: "greenhouse",
    });
  });

  it.each([
    ["email", "sam@example.com"],
    ["name", "Sam Rivera"],
    ["sessionToken", "abc123"],
    ["cookie", "better-auth.session_token=xyz"],
    ["authorization", "Bearer xyz"],
    ["apiKey", "sk-ant-api03-xyz"],
    ["resumeText", "Experienced developer..."],
    ["databaseUrl", "postgres://u:p@host/db"],
    ["password", "hunter2"],
  ])("redacts the sensitive field %s", (key, value) => {
    const { logger, last } = capture();

    logger.info("something", { [key]: value });

    expect(last()[key]).toBe("[redacted]");
    expect(JSON.stringify(last())).not.toContain(value);
  });

  it.each([
    ["an email address", "no user sam.rivera+jobs@example.com found", "sam.rivera+jobs@example.com"],
    ["a connection string", "connect failed: postgres://app:s3cret@ep-x.neon.tech/db", "s3cret"],
    ["an Anthropic key", "auth failed for sk-ant-api03-AbC_123-xyz", "sk-ant-api03-AbC_123-xyz"],
    ["a bearer token", "header was Bearer eyJhbGciOi.payload.sig", "eyJhbGciOi.payload.sig"],
    ["a phone number", "call (713) 555-0142 now", "555-0142"],
    ["a phone number without separators", "call 7135550142 now", "7135550142"],
  ])("scrubs %s from free text", (_label, text, secret) => {
    const { logger, last } = capture();

    logger.info("something", { detail: text });

    expect(JSON.stringify(last())).not.toContain(secret);
  });

  it("logs a database error's name and code only, since its message can quote the bad value", () => {
    const { logger, last } = capture();
    const err = Object.assign(new Error('invalid input syntax for type uuid: "Sam Rivera"'), {
      code: "22P02",
      detail: "Key (email)=(sam@example.com) already exists.",
    });

    logger.error("request_failed", err, { route: "/api/profile" });

    expect(last()).toEqual({
      level: "error",
      event: "request_failed",
      route: "/api/profile",
      error: { name: "Error", code: "22P02" },
    });
  });

  describe("a failed query, whose message lists every value it sent", () => {
    const secret = "I led the night shift at St Mary's Hospital";
    const cause = Object.assign(new Error("deadlock detected"), { code: "40P01" });
    const failed = new DrizzleQueryError('insert into "matches" values ($1)', [secret], cause);

    it.each([
      ["as it is", failed, { name: "DrizzleQueryError", code: "40P01" }],
      [
        "without a coded cause",
        new DrizzleQueryError("select $1", [secret], new Error("timeout")),
        { name: "DrizzleQueryError" },
      ],
      [
        "wrapped in another error",
        new Error("saving failed", { cause: failed }),
        { name: "Error", code: "40P01" },
      ],
      ["copied into another error", new Error(`saving failed: ${failed.message}`), { name: "Error" }],
    ])("logs its name and code only, %s", (_label, err, logged) => {
      const { logger, last } = capture();

      logger.error("scheduled_scoring_failed", err);

      expect(last().error).toEqual(logged);
      expect(JSON.stringify(last())).not.toContain("St Mary");
    });
  });

  it("logs a coded error's scrubbed message too when asked, for tests", () => {
    const lines: string[] = [];
    const logger = createLogger((line) => lines.push(line), { codedErrorMessages: true });
    const err = Object.assign(new Error("Missing tables accounts for sam@example.com"), {
      code: "SCHEMA_MISMATCH",
    });

    logger.error("request_failed", err);

    expect(JSON.parse(lines[0]!).error).toEqual({
      name: "Error",
      code: "SCHEMA_MISMATCH",
      message: "Missing tables accounts for [email]",
    });
  });

  it("logs an uncoded error's scrubbed message but never its stack", () => {
    const { logger, last } = capture();

    logger.error("request_failed", new Error("no user sam@example.com"));

    expect(last().error).toEqual({ name: "Error", message: "no user [email]" });
    expect(JSON.stringify(last())).not.toContain(" at ");
  });

  it("does not crash on values that are not plain", () => {
    const { logger, last } = capture();

    logger.info("something", { when: new Date("2026-12-01T00:00:00Z"), nested: { email: "a@b.co" } });

    expect(last().when).toBe("2026-12-01T00:00:00.000Z");
    expect(JSON.stringify(last())).not.toContain("a@b.co");
  });
});
