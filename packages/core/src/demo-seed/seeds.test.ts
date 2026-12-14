import { checklist } from "@ardua/shared";
import { describe, expect, it } from "vitest";
import { REAL_DEMO_SEED } from "./seeds.ts";

const { listings, handAdded, applications } = REAL_DEMO_SEED;
const HOUR_MS = 60 * 60 * 1000;
const matches = [...listings.map((l) => l.match), ...Object.values(handAdded).flatMap((l) => l.match ?? [])];
const rows = matches.flatMap((m) => m.checklist.requirements);

// Checked loosely, naming no Job Listing, so a fresh snapshot keeps passing.
describe("the real demo seed", () => {
  it("holds real Job Listings with unique ids, each with its company's domain for the logo", () => {
    expect(listings.length).toBeGreaterThanOrEqual(20);
    expect(new Set(listings.map((l) => l.id)).size).toBe(listings.length);
    for (const l of listings) expect(l.companyDomain, l.title).toMatch(/^[\w.-]+\.\w+$/);
  });

  it("stores every Match checklist in the shape the AI returns", () => {
    for (const m of matches) expect(() => checklist.parse(m.checklist)).not.toThrow();
  });

  it("covers every special case, between real scoring and the Job Listings added by hand", () => {
    expect(matches.some((m) => m.checklist.location === "unclear")).toBe(true); // Check location
    expect(matches.some((m) => m.checklist.location === "conflict")).toBe(true); // Probably not for you
    expect(matches.some((m) => m.checklist.contradictory)).toBe(true); // Check this
    expect(matches.some((m) => m.scoredBeforeProfileChange)).toBe(true);
    expect(matches.some((m) => m.isLoose)).toBe(true);
    expect(rows.some((r) => !r.verified)).toBe(true); // Couldn't verify
    expect(rows.some((r) => r.evidenceSource === "profile")).toBe(true); // From your Profile
    expect(rows.some((r) => r.kind === "soft")).toBe(true);
  });

  it("has Applications covering every Stage, each on a Job Listing in the seed and begun after it was posted", () => {
    expect(new Set(applications.map((a) => a.stages.at(-1)!.stage))).toEqual(
      new Set(["saved", "applied", "interviewing", "offer", "rejected", "withdrawn"]),
    );
    for (const a of applications) {
      const postedHoursAgo =
        "shared" in a.listing
          ? listings.find((l) => l.id === (a.listing as { shared: string }).shared)?.postedHoursAgo
          : (handAdded[a.listing.handAdded]?.postedDaysAgo ?? NaN) * 24;
      expect(postedHoursAgo, JSON.stringify(a.listing)).toBeDefined();
      expect(a.stages[0]!.daysAgo * 24 * HOUR_MS).toBeLessThanOrEqual(postedHoursAgo! * HOUR_MS);
    }
  });
});
