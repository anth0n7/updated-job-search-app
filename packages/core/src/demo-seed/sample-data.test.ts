import { checklist, matchLabels } from "@ardua/shared";
import { describe, expect, it } from "vitest";
import { settleMatch } from "../label-rules.ts";
import { SAMPLE_JOB_LISTINGS } from "./sample-job-listings.ts";
import { APPLICATIONS, RESUME_REDACTED_TEXT, SKILLS } from "./sample-user.ts";

const listings = Object.values(SAMPLE_JOB_LISTINGS);
const rows = listings.flatMap((l) => l.match.checklist.requirements.map((r) => ({ listing: l, r })));

describe("the sample data", () => {
  it("holds about 30 Job Listings with unique ids", () => {
    expect(listings.length).toBeGreaterThanOrEqual(28);
    expect(new Set(listings.map((l) => l.id)).size).toBe(listings.length);
  });

  it("stores every Match checklist in the shape the AI returns", () => {
    for (const l of listings) expect(() => checklist.parse(l.match.checklist), l.title).not.toThrow();
  });

  it("quotes each Job Listing's own words", () => {
    for (const { listing, r } of rows) expect(listing.description, listing.title).toContain(r.listingQuote);
    for (const l of listings) expect(l.description).toContain(l.match.checklist.locationQuote);
  });

  it("quotes the redacted Resume or the Profile for every verified piece of evidence", () => {
    const profileSkills = SKILLS.map((s) => s.name);
    for (const { r } of rows) {
      if (!r.verified || r.evidenceSource === "none") continue;
      if (r.evidenceSource === "resume") expect(RESUME_REDACTED_TEXT).toContain(r.evidenceQuote);
      else expect(profileSkills).toContain(r.evidenceQuote);
    }
  });

  it("covers every Match label and special case", () => {
    const labels = listings.map((l) => settleMatch(l.match.checklist, { isLoose: l.match.isLoose }).label);
    expect(new Set(labels)).toEqual(new Set(matchLabels));
    const all = listings.map((l) => l.match);
    expect(all.some((m) => m.checklist.location === "unclear")).toBe(true); // Check location
    expect(all.some((m) => m.checklist.location === "conflict")).toBe(true); // Probably not for you
    expect(all.some((m) => m.checklist.contradictory)).toBe(true); // Check this
    expect(all.some((m) => m.scoredBeforeProfileChange)).toBe(true);
    expect(all.some((m) => m.isLoose)).toBe(true);
    expect(rows.some(({ r }) => !r.verified)).toBe(true); // Couldn't verify
    expect(rows.some(({ r }) => r.evidenceSource === "profile")).toBe(true); // From your Profile
    expect(rows.some(({ r }) => r.kind === "soft")).toBe(true);
    expect(listings.some((l) => l.salaryText === null)).toBe(true);
  });

  it("has Applications covering every Stage", () => {
    expect(new Set(APPLICATIONS.map((a) => a.stages.at(-1)!.stage))).toEqual(
      new Set(["saved", "applied", "interviewing", "offer", "rejected", "withdrawn"]),
    );
  });
});
