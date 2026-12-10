import { describe, expect, it } from "vitest";
import { experienceYears, type YearsEntry } from "./experience-years.ts";

const NOW = new Date("2026-12-09T12:00:00Z");

const job = (overrides: Partial<YearsEntry>): YearsEntry => ({
  field: "Software development",
  kind: "professional",
  startDate: "2022-01",
  endDate: "2022-12",
  partTime: false,
  ...overrides,
});

describe("experienceYears", () => {
  it.each<{ name: string; entries: YearsEntry[]; professional: object[]; internships?: object[] }>([
    {
      name: "counts both end months of one entry",
      entries: [job({ startDate: "2022-09", endDate: "2024-05" })],
      professional: [{ field: "Software development", months: 21, approximate: false }],
    },
    {
      name: "counts overlapping months in one field once",
      entries: [
        job({ startDate: "2020-01", endDate: "2020-12" }),
        job({ startDate: "2020-07", endDate: "2021-06" }),
      ],
      professional: [{ field: "Software development", months: 18, approximate: false }],
    },
    {
      name: "keeps each field's total apart, even for months worked in both",
      entries: [
        job({ field: "IT support", startDate: "2021-01", endDate: "2021-06" }),
        job({ startDate: "2021-04", endDate: "2021-09" }),
      ],
      professional: [
        { field: "IT support", months: 6, approximate: false },
        { field: "Software development", months: 6, approximate: false },
      ],
    },
    {
      name: "counts part-time entries by calendar time",
      entries: [job({ partTime: true, startDate: "2022-09", endDate: "2023-08" })],
      professional: [{ field: "Software development", months: 12, approximate: false }],
    },
    {
      name: "lists internships separately, never as professional years",
      entries: [
        job({ kind: "internship", startDate: "2025-06", endDate: "2025-12" }),
        job({ field: "IT support", startDate: "2022-09", endDate: "2024-05" }),
      ],
      professional: [{ field: "IT support", months: 21, approximate: false }],
      internships: [{ field: "Software development", months: 7, approximate: false }],
    },
    {
      name: "doesn't count volunteer or project entries",
      entries: [
        job({ kind: "volunteer", startDate: "2019-01", endDate: "2019-12" }),
        job({ kind: "project", startDate: "2020-01", endDate: "2020-12" }),
      ],
      professional: [],
    },
    {
      name: "runs an ongoing entry to this month",
      entries: [job({ startDate: "2026-01", endDate: null })],
      professional: [{ field: "Software development", months: 12, approximate: false }],
    },
    {
      name: "stops an end date after this month at this month",
      entries: [job({ startDate: "2025-01", endDate: "2030-12" })],
      professional: [{ field: "Software development", months: 24, approximate: false }],
    },
    {
      name: "doesn't count an ongoing entry that starts after this month",
      entries: [job({ startDate: "2027-02", endDate: null })],
      professional: [],
    },
    {
      name: "doesn't count an entry that starts and ends after this month",
      entries: [job({ startDate: "2027-02", endDate: "2028-06" })],
      professional: [],
    },
    {
      name: "doesn't count a year-only entry that starts after this year",
      entries: [job({ startDate: "2027", endDate: "2029" })],
      professional: [],
    },
    {
      // December 2022 to January 2024.
      name: "reads year-only dates as the shortest span that fits, marked approximate",
      entries: [job({ startDate: "2022", endDate: "2024" })],
      professional: [{ field: "Software development", months: 14, approximate: true }],
    },
    {
      name: "counts a year-only entry that starts and ends in the same year as one month",
      entries: [job({ startDate: "2023", endDate: "2023" })],
      professional: [{ field: "Software development", months: 1, approximate: true }],
    },
    {
      name: "never starts a year-only entry after its month-dated end",
      entries: [job({ startDate: "2023", endDate: "2023-03" })],
      professional: [{ field: "Software development", months: 1, approximate: true }],
    },
    {
      // June 2022 itself, not January: the entry can't end before it starts.
      name: "never ends a year-only entry before its month-dated start",
      entries: [
        job({ startDate: "2022-06", endDate: "2022" }),
        job({ startDate: "2022-01", endDate: "2022-01" }),
      ],
      professional: [{ field: "Software development", months: 2, approximate: true }],
    },
    {
      name: "marks a field approximate when any of its entries is",
      entries: [
        job({ startDate: "2020-01", endDate: "2020-12" }),
        job({ startDate: "2021-03", endDate: "2022" }),
      ],
      professional: [{ field: "Software development", months: 23, approximate: true }],
    },
    {
      name: "treats fields that differ only in capitals or spacing as one, named as first written",
      entries: [
        job({ field: "Software development", startDate: "2020-01", endDate: "2020-06" }),
        job({ field: " software  Development", startDate: "2020-04", endDate: "2020-09" }),
      ],
      professional: [{ field: "Software development", months: 9, approximate: false }],
    },
  ])("$name", ({ entries, professional, internships = [] }) => {
    expect(experienceYears(entries, NOW)).toEqual({ professional, internships });
  });
});
