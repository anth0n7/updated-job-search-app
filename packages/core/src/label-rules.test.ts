import type { Checklist, ChecklistRequirement } from "@ardua/shared";
import { describe, expect, it } from "vitest";
import { settleMatch } from "./label-rules.ts";

const row = (extra: Partial<ChecklistRequirement> = {}): ChecklistRequirement => ({
  kind: "skill",
  mustHave: true,
  yearsRequired: null,
  yearsShown: null,
  verdict: "met",
  listingQuote: "listing words",
  evidenceQuote: "resume words",
  evidenceSource: "resume",
  verified: true,
  ...extra,
});
const met = row();
const partial = row({ verdict: "partial" });
const notMet = row({ verdict: "not_met" });
const unknown = row({ verdict: "unknown" });
const unverified = row({ verdict: "not_met", verified: false });
const soft = row({ verdict: "not_met", kind: "soft" });
const niceToHave = row({ verdict: "not_met", mustHave: false });

const judged = (requirements: ChecklistRequirement[], over: Partial<Checklist> = {}): Checklist => ({
  version: 1,
  work: "target",
  location: "ok",
  locationQuote: "",
  contradictory: false,
  summary: "",
  requirements,
  ...over,
});
const years = (required: number, shown: number | null) =>
  row({ kind: "experience", yearsRequired: required, yearsShown: shown, verdict: "unknown" });
const labelOf = (
  requirements: ChecklistRequirement[],
  over: Partial<Checklist> | undefined,
  isLoose: boolean,
) => settleMatch(judged(requirements, over), { isLoose }).label;

describe("the label of a Match", () => {
  it.each<[string, string, ChecklistRequirement[], Partial<Checklist>?]>([
    ["strong", "a target role, all met", [met, met]],
    ["strong", "a target role, one partial", [met, partial]],
    ["strong", "a target role that states no must-haves", []],
    ["good", "a target role, two partial", [met, met, partial, partial]],
    ["good", "a related role, all met", [met, met], { work: "related" }],
    ["stretch", "one not met", [met, met, met, notMet]],
    ["stretch", "more partial than met", [met, partial, partial]],
    ["good", "as many partial as met", [met, met, partial, partial]],
    ["stretch", "more than half unknown", [met, unknown, unknown]],
    ["strong", "exactly half unknown", [met, met, unknown, unknown]],
    ["stretch", "more than half couldn't be verified", [met, unverified, unverified]],
    ["unlikely", "two not met", [met, met, met, notMet, notMet]],
    ["unlikely", "unrelated work, all met", [met], { work: "unrelated" }],
    ["strong", "soft traits and nice-to-haves not met", [met, soft, soft, niceToHave, niceToHave]],
    ["strong", "years met exactly", [met, years(2, 2)]],
    ["strong", "one year short", [met, years(2, 1)]],
    ["stretch", "over one year short", [met, met, years(3, 1.5)]],
    ["stretch", "exactly two years short", [met, met, years(3, 1)]],
    ["unlikely", "more than two years short", [met, met, years(5, 2.5)]],
    [
      "strong",
      "enough years only with adjacent work",
      [met, { ...years(3, 0), yearsWithAdjacent: 4, verdict: "partial" }],
    ],
    ["unlikely", "no years shown for a listing that wants three", [met, met, years(3, null)]],
    ["strong", "years short on a nice-to-have", [met, { ...years(9, 0), mustHave: false }]],
    ["strong", "years that couldn't be verified", [met, met, { ...years(9, 0), verified: false }]],
    [
      "strong",
      "eligibility, even with years",
      [met, { ...years(5, 0), kind: "eligibility", verdict: "unknown" }, met],
    ],
    ["strong", "a location conflict doesn't change the label", [met], { location: "conflict" }],
  ])("%s: %s", (label, _why, requirements, over) => {
    expect(labelOf(requirements, over, false)).toBe(label);
  });
});

describe("the label of a Loose Match", () => {
  it.each<[string, string, ChecklistRequirement[], Partial<Checklist>?]>([
    ["possible", "everything met", [met]],
    ["possible", "details missing from the Profile", [notMet, notMet, notMet]],
    ["possible", "no years in the Profile", [years(5, null)]],
    ["possible", "zero years in the Profile", [years(5, 0)]],
    ["possible", "up to two years short", [years(5, 3)]],
    ["possible", "an unclear location", [met], { location: "unclear" }],
    ["unlikely", "unrelated work", [met], { work: "unrelated" }],
    ["unlikely", "a location conflict", [met], { location: "conflict" }],
    ["unlikely", "the Profile's own years more than two short", [years(5, 1)]],
  ])("%s: %s", (label, _why, requirements, over) => {
    expect(labelOf(requirements, over, true)).toBe(label);
  });
});

describe("the verdict code settles on", () => {
  it.each<[string, string, Partial<ChecklistRequirement>, boolean]>([
    [
      "met",
      "enough years, whatever the AI said",
      { yearsRequired: 2, yearsShown: 3, verdict: "not_met" },
      false,
    ],
    [
      "partial",
      "enough years only with adjacent work, however many",
      { yearsRequired: 2, yearsShown: 0, yearsWithAdjacent: 9 },
      false,
    ],
    [
      "partial",
      "up to a year short with adjacent work",
      { yearsRequired: 1.5, yearsShown: 0, yearsWithAdjacent: 7 / 12 },
      false,
    ],
    [
      "not_met",
      "over a year short even with adjacent work",
      { yearsRequired: 8, yearsShown: 0, yearsWithAdjacent: 3 },
      false,
    ],
    ["partial", "up to a year short", { yearsRequired: 2, yearsShown: 1, verdict: "met" }, false],
    ["not_met", "over a year short", { yearsRequired: 2, yearsShown: 0.9, verdict: "met" }, false],
    ["not_met", "no years shown", { yearsRequired: 2, yearsShown: null, verdict: "unknown" }, false],
    ["unknown", "no years shown, Loose Match", { yearsRequired: 2, yearsShown: null }, true],
    ["unknown", "zero years shown, Loose Match", { yearsRequired: 2, yearsShown: 0 }, true],
    ["not_met", "zero years required says nothing", { yearsRequired: 0, verdict: "not_met" }, false],
    ["unknown", "eligibility is never judged", { kind: "eligibility", verdict: "not_met" }, false],
    ["unknown", "a detail missing from a Loose Match's Profile", { verdict: "not_met" }, true],
    ["unknown", "a quote that couldn't be verified", { verdict: "met", verified: false }, false],
    [
      "unknown",
      "years whose quote couldn't be verified",
      { yearsRequired: 2, yearsShown: 3, verified: false },
      false,
    ],
    ["partial", "anything else is the AI's verdict", { verdict: "partial" }, true],
  ])("%s: %s", (verdict, _why, over, isLoose) => {
    const settled = settleMatch(judged([row(over)]), { isLoose });
    expect(settled.checklist.requirements[0]!.verdict).toBe(verdict);
  });
});

describe("a settled Match", () => {
  it("counts must-haves not fully met, leaving out soft traits, nice-to-haves and unverified quotes", () => {
    const settled = settleMatch(judged([met, partial, notMet, unverified, soft, niceToHave, years(5, 4)]), {
      isLoose: false,
    });
    expect(settled.missedMustHaves).toBe(3);
  });

  it("is the same when settled again", () => {
    for (const isLoose of [false, true]) {
      const once = settleMatch(judged([met, partial, unverified, years(3, 0), years(2, null)]), { isLoose });
      expect(settleMatch(once.checklist, { isLoose })).toEqual(once);
    }
  });
});
