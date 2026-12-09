import type { ExperienceKind, FieldTotal } from "@ardua/shared";

// What the years calculation reads from an experience entry. Dates are "YYYY-MM" or "YYYY";
// a null end date means the entry is ongoing.
export interface YearsEntry {
  field: string;
  kind: ExperienceKind;
  startDate: string;
  endDate: string | null;
  partTime: boolean;
}

// Months of experience per field, calculated from the entries and never stored. Overlapping
// months in one field count once; part-time counts by calendar time. Only professional entries
// count as years; internships are totalled separately, and volunteer and project entries not at
// all. A year-only date is read as the shortest span that fits, and marks its total approximate.
// Nothing after this month counts.
export function experienceYears(entries: YearsEntry[], now: Date) {
  const thisMonth = now.getUTCFullYear() * 12 + now.getUTCMonth();
  return {
    professional: totalByField(
      entries.filter((e) => e.kind === "professional"),
      thisMonth,
    ),
    internships: totalByField(
      entries.filter((e) => e.kind === "internship"),
      thisMonth,
    ),
  };
}

// Months per field, each calendar month counted once however many entries cover it.
function totalByField(entries: YearsEntry[], thisMonth: number): FieldTotal[] {
  const fields = new Map<string, { field: string; months: Set<number>; approximate: boolean }>();
  for (const e of entries) {
    // Months not yet worked don't count: an entry that starts after this month counts nothing.
    if (monthOf(e.startDate, "earliest") > thisMonth) continue;
    const key = e.field.trim().replace(/\s+/g, " ").toLowerCase();
    const group = fields.get(key) ?? { field: e.field.trim(), months: new Set<number>(), approximate: false };
    fields.set(key, group);
    // The shortest span that fits: a year-only start is read as late as it can be and a
    // year-only end as early, but neither past the other end's month.
    const latestStart = monthOf(e.startDate, "latest");
    const earliestEnd = e.endDate ? Math.min(monthOf(e.endDate, "earliest"), thisMonth) : thisMonth;
    const startGives = isYearOnly(e.startDate) || !e.endDate;
    const start = latestStart > earliestEnd && startGives ? earliestEnd : latestStart;
    const end = Math.max(earliestEnd, start);
    for (let m = start; m <= end; m++) group.months.add(m);
    if (isYearOnly(e.startDate) || (e.endDate && isYearOnly(e.endDate))) group.approximate = true;
  }
  return [...fields.values()].map((g) => ({
    field: g.field,
    months: g.months.size,
    approximate: g.approximate,
  }));
}

const isYearOnly = (date: string) => !date.includes("-");

// Months since year 0. A year-only date reads as its earliest or latest month.
function monthOf(date: string, yearOnly: "earliest" | "latest"): number {
  const [year, month] = date.split("-").map(Number);
  return year! * 12 + (month === undefined ? (yearOnly === "earliest" ? 0 : 11) : month - 1);
}
