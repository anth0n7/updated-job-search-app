import { connectDatabase, createLogger } from "@ardua/core";
import { createFakeClock, FICTIONAL_DEMO_SEED } from "@ardua/core/testing";
import request from "supertest";
import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "./app.ts";
import { TEST_AUTH_SECRET } from "./testing.ts";

const clock = createFakeClock(new Date("2026-12-01T12:00:00Z"));
// Nothing listens on port 1, so every query fails.
const unreachable = connectDatabase("postgres://ardua:s3cret-pw@127.0.0.1:1/ardua");
afterAll(() => unreachable.close());

describe("API errors", () => {
  it("answers a failed request with a generic 500 and logs no secrets", async () => {
    const lines: string[] = [];
    const app = createApp({
      db: unreachable.db,
      clock,
      authSecret: TEST_AUTH_SECRET,
      demoSeed: FICTIONAL_DEMO_SEED,
      logger: createLogger((l) => lines.push(l)),
    });

    const res = await request(app).post("/api/demo");

    expect(res.status).toBe(500);
    expect(res.body).toEqual({ error: "Something went wrong" });
    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      level: "error",
      event: "request_failed",
      method: "POST",
      path: "/api/demo",
    });
    expect(lines.join()).not.toContain("s3cret-pw");
  });

  it("answers an unknown API route with a JSON 404", async () => {
    const app = createApp({
      db: unreachable.db,
      clock,
      authSecret: TEST_AUTH_SECRET,
      demoSeed: FICTIONAL_DEMO_SEED,
      logger: createLogger(() => {}),
    });

    const res = await request(app).get("/api/nothing-here");

    expect(res.status).toBe(404);
    expect(res.body).toEqual({ error: "Not found" });
  });
});
