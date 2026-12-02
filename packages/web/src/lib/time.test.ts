import { describe, expect, it } from "vitest";
import { postedAgo } from "./time.ts";

const now = new Date("2026-12-01T12:00:00Z");
const before = (ms: number) => new Date(now.getTime() - ms).toISOString();
const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

describe("postedAgo", () => {
  it.each([
    { iso: before(20 * 1000), text: "Just now" },
    { iso: before(15 * MIN), text: "15m ago" },
    { iso: before(2 * HOUR), text: "2h ago" },
    { iso: before(23 * HOUR + 59 * MIN), text: "23h ago" },
    { iso: before(DAY), text: "1d ago" },
    { iso: before(29 * DAY), text: "29d ago" },
    { iso: before(30 * DAY), text: "1mo ago" },
    { iso: before(75 * DAY), text: "2mo ago" },
    // A posted time slightly in the future (clock skew) reads as now.
    { iso: before(-5 * MIN), text: "Just now" },
  ])("$text", ({ iso, text }) => {
    expect(postedAgo(iso, now)).toBe(text);
  });
});
