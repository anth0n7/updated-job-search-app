import type { EmploymentType, Level, Preferences } from "@ardua/shared";
import { workModes } from "@ardua/shared";
import { bordersOf, stateNames } from "./us-states.ts";

// The Profile filters: which Job Listings are so clearly wrong for a User that no AI is spent on
// them. Only obvious failures are dropped, because a dropped Job Listing is hidden; anything
// unclear goes on to the AI, which can't hide one. They read what the Job Listing states in its
// title, location text and work mode.

export interface FilteredListing {
  title: string;
  locationText: string | null;
  workMode: (typeof workModes)[number] | null;
}

// Why the Profile rules this Job Listing out, in words for the User, or null when it doesn't.
export function outsideProfile(listing: FilteredListing, prefs: Preferences): string | null {
  return wrongEmploymentType(listing, prefs) ?? wrongLevel(listing, prefs) ?? wrongPlace(listing, prefs);
}

// Employment type --------------------------------------------------------------

const EMPLOYMENT_TYPE_NAMES: Record<EmploymentType, string> = {
  full_time: "full-time",
  part_time: "part-time",
  contract: "contract",
  internship: "an internship",
};

// Contract counts only set apart from the job's name: "Contract Specialist" is
// ordinary work. So does an internship: an "Internship Coordinator" isn't an intern.
const TITLE_EMPLOYMENT_TYPES: [EmploymentType, RegExp][] = [
  ["full_time", /\bfull[\s-]?time\b/i],
  ["part_time", /\bpart[\s-]?time\b/i],
  ["contract", /\([^)]*\bcontract\b[^)]*\)|[-–—|,]\s*contract(or)?\s*$|\bcontract[\s-]to[\s-]hire\b/i],
  ["internship", /\bintern(ship)?\b(?=\s*($|[^\w\s]|spring\b|summer\b|fall\b|winter\b|20\d\d\b))/i],
];

function wrongEmploymentType({ title }: FilteredListing, prefs: Preferences): string | null {
  const stated = TITLE_EMPLOYMENT_TYPES.filter(([, pattern]) => pattern.test(title)).map(([type]) => type);
  if (stated.length === 0 || stated.some((type) => prefs.employmentTypes.includes(type))) return null;
  return `It's ${EMPLOYMENT_TYPE_NAMES[stated[0]!]}, which isn't an employment type in your Profile.`;
}

// Level ------------------------------------------------------------------------

const LEVEL_RANK: Record<Level, number> = { entry: 0, mid: 1, senior: 2, lead: 3 };
// Levels this far apart are an obvious mismatch; next-door ones are the AI's call.
const LEVELS_APART = 2;

// "Senior" names the people served, not the level, in "Senior Living Nurse". "Staff Nurse",
// "Lead Generation" and "Principal" (of a school) are ordinary titles, so those words count only
// in front of an engineering or design title. Nor is a "Funeral Director" or a director's assistant.
const TITLE_LEVELS: [Level, RegExp][] = [
  ["lead", /^(?!.*\bassistant\b).*(\b(director of|vice president|vp|head of)\b|\bchief\s+\w+\s+officer\b)/i],
  ["lead", /\b(staff|principal|lead)\s+(\w+\s+)?(engineer|developer|designer|scientist|architect)\b/i],
  ["senior", /\b(senior|sr)\b\.?(?!\s+(care|living|center|centre|services?|citizens?|housing|community))/i],
  ["entry", /\b(junior|jr|entry[\s-]level)\b/i],
];

function wrongLevel({ title }: FilteredListing, prefs: Preferences): string | null {
  const stated = TITLE_LEVELS.find(([, pattern]) => pattern.test(title));
  if (!stated) return null;
  const [level, pattern] = stated;
  // The User asked for that word themselves ("of" makes "Nursing Director" read like "Director of").
  if (prefs.targetTitles.some((target) => pattern.test(`${target} of`))) return null;
  if (Math.abs(LEVEL_RANK[level] - LEVEL_RANK[prefs.level]) < LEVELS_APART) return null;
  return "Its title names a level far from the one in your Profile.";
}

// Location ----------------------------------------------------------------------

function wrongPlace({ locationText, workMode }: FilteredListing, prefs: Preferences): string | null {
  const text = locationText ?? "";
  const remote = workMode === "remote" || /\b(remote|anywhere)\b/i.test(text);
  if (remote) {
    if (workMode === "remote" && !prefs.workModes.includes("remote")) {
      return "It's remote, which isn't a work mode in your Profile.";
    }
    return null;
  }
  if (workMode && prefs.workModes.every((mode) => mode === "remote")) {
    return "It isn't remote, and remote is the only work mode in your Profile.";
  }

  // Only when every place the listing names is in a known state, none of them one the User
  // accepts or next door to it: a border can run through the middle of a commute.
  const stated = statesIn(text);
  if (stated.states.length === 0 || !stated.complete) return null;
  const places = prefs.acceptablePlaces.filter((place) => !/\bremote\b/i.test(place));
  const accepted = places.map(statesIn);
  // A place such as "Chicago area" could be anywhere as far as code knows.
  if (!accepted.every((place) => place.complete)) return null;
  const near = new Set([prefs.homeState, ...accepted.flatMap((place) => place.states)]);
  for (const state of [...near]) for (const border of bordersOf(state)) near.add(border);
  if (stated.states.some((state) => near.has(state))) return null;
  return "Everywhere it names is far from the places in your Profile.";
}

// The US states a place text names, and whether every place in it named one. "Denver, CO or Reno,
// NV" names two; "Chicago area" and "Denver; London" aren't complete.
function statesIn(text: string): { states: string[]; complete: boolean } {
  const places = text
    .split(/[;|/•\n]|\s(?:or|and)\s/)
    .map((place) => place.trim())
    .filter(Boolean);
  const found = places.map(stateOf);
  return {
    states: found.filter((state) => state !== null),
    complete: places.length > 0 && found.every((state) => state !== null),
  };
}

// The one state a place names: "Columbus, OH", "Columbus, Ohio, United States", "Ohio".
function stateOf(place: string): string | null {
  const parts = place
    .split(",")
    .map((part) => part.replace(/\b\d{5}(-\d{4})?\b/, "").trim())
    .filter((part) => part && !/^(us|usa|u\.s\.a?\.?|united states)$/i.test(part));
  const last = parts.at(-1);
  if (!last || parts.length > 2) return null;
  // Two letters on their own could be anything; after a city they're a state.
  if (parts.length === 2 && /^[A-Z]{2}$/.test(last) && Object.hasOwn(stateNames, last)) return last;
  const named = Object.entries(stateNames).find(([, name]) => name.toLowerCase() === last.toLowerCase());
  return named?.[0] ?? null;
}
