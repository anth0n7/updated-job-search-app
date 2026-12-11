import { searchCriteria, workModes, type SearchCriteria } from "@ardua/shared";
import { WORK_MODES } from "@/components/JobCard";

// Posted within, as choices: days, and how each reads.
export const POSTED_WITHIN: { days: number; label: string }[] = [
  { days: 1, label: "24 hours" },
  { days: 3, label: "3 days" },
  { days: 7, label: "7 days" },
  { days: 14, label: "14 days" },
  { days: 30, label: "30 days" },
];

export const postedWithinLabel = (days: number): string =>
  POSTED_WITHIN.find((p) => p.days === days)?.label ?? `${days} days`;

// The search criteria in the page's address. An address edited into nonsense is no search.
export function criteriaFromParams(params: URLSearchParams): SearchCriteria {
  const within = params.get("within");
  const parsed = searchCriteria.safeParse({
    keywords: params.get("keywords") ?? "",
    places: params.getAll("place"),
    workModes: workModes.filter((m) => params.getAll("mode").includes(m)),
    postedWithinDays: within === null ? null : Number(within),
  });
  return parsed.success ? parsed.data : searchCriteria.parse({});
}

export function criteriaToParams(c: SearchCriteria): URLSearchParams {
  const params = new URLSearchParams();
  if (c.keywords) params.set("keywords", c.keywords);
  for (const place of c.places) params.append("place", place);
  for (const mode of c.workModes) params.append("mode", mode);
  if (c.postedWithinDays !== null) params.set("within", String(c.postedWithinDays));
  return params;
}

// "nurse · Columbus, OH or Remote · Hybrid, On-site · posted within 14 days"
export function describeCriteria(c: SearchCriteria): string {
  return [
    c.keywords,
    c.places.join(" or "),
    c.workModes.map((m) => WORK_MODES[m]).join(", "),
    c.postedWithinDays === null ? "" : `posted within ${postedWithinLabel(c.postedWithinDays)}`,
  ]
    .filter(Boolean)
    .join(" · ");
}
