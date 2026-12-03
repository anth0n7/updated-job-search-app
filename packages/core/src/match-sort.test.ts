import type { Checklist, ChecklistRequirement } from "@ardua/shared";
import { describe, expect, it } from "vitest";
import { matchSortColumns } from "./match-sort.ts";

function row(
  verdict: ChecklistRequirement["verdict"],
  extra: Partial<ChecklistRequirement> = {},
): ChecklistRequirement {
  return {
    kind: "skill",
    mustHave: true,
    yearsRequired: null,
    yearsShown: null,
    verdict,
    listingQuote: "q",
    evidenceQuote: "",
    evidenceSource: "none",
    verified: true,
    ...extra,
  };
}

function checklist(over: Partial<Checklist>): Checklist {
  return {
    version: 1,
    work: "target",
    location: "ok",
    locationQuote: "",
    contradictory: false,
    summary: "",
    requirements: [],
    ...over,
  };
}

describe("matchSortColumns", () => {
  it.each([
    { name: "all met", rows: [row("met"), row("met")], missed: 0 },
    {
      name: "partial and not met both count as missed",
      rows: [row("partial"), row("not_met"), row("met")],
      missed: 2,
    },
    { name: "unknown is not missed", rows: [row("unknown")], missed: 0 },
    { name: "nice-to-haves never count", rows: [row("not_met", { mustHave: false })], missed: 0 },
    { name: "soft traits never count", rows: [row("not_met", { kind: "soft" })], missed: 0 },
    {
      name: "Couldn't verify is unknown, never missed",
      rows: [row("partial", { verified: false }), row("not_met", { verified: false })],
      missed: 0,
    },
  ])("counts missed must-haves: $name", ({ rows, missed }) => {
    expect(matchSortColumns(checklist({ requirements: rows })).missedMustHaves).toBe(missed);
  });

  it.each([
    { work: "target", isTargetRole: true },
    { work: "related", isTargetRole: false },
    { work: "unrelated", isTargetRole: false },
  ] as const)("puts target roles first: $work", ({ work, isTargetRole }) => {
    expect(matchSortColumns(checklist({ work })).isTargetRole).toBe(isTargetRole);
  });

  it.each([
    { location: "ok", hasConflict: false },
    { location: "unclear", hasConflict: false },
    { location: "conflict", hasConflict: true },
  ] as const)(
    "sends only location conflicts to Probably not for you: $location",
    ({ location, hasConflict }) => {
      expect(matchSortColumns(checklist({ location })).hasConflict).toBe(hasConflict);
    },
  );
});
