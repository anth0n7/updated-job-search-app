import type { workModes } from "@ardua/shared";
import {
  CITY_NAMES,
  COUNTRIES,
  fold,
  isCountryCode,
  isNamesakeTown,
  isStateCode,
  PROVINCE_CODES,
  PROVINCES,
  REGIONS,
  STATES,
  US_AREAS,
  US_REGIONS,
  type CityName,
  type Home,
  type Place,
  type Region,
} from "./place-names.ts";

export type { Place, Region };

// Reads where a job is from a Job Source's own words, by rules alone: "Austin, TX; Remote - Canada".
// The text is split into a list of places, each into names (the longest one known wins), and the
// names around one settle what it means: "Ontario, CA" is in California, "Toronto, Ontario" isn't.

export type WorkMode = (typeof workModes)[number];

export interface ParsedLocation {
  places: Place[];
  workMode: WorkMode | null;
}

export function parseLocation(text: string | null): ParsedLocation {
  const segments = splitList(text ?? "").map(readSegment);
  const all = segments.flatMap((s) => s.names);
  const elsewhere: Elsewhere = {
    states: new Set(all.flatMap((n) => n.state ?? [])),
    countries: new Set([...countriesNamed(all), ...countriesImplied(all)]),
  };
  const places = segments.map((s) => placesIn(s.names, elsewhere));
  return {
    places: unique(places.flat()),
    workMode: overallMode(segments.map((s, i) => ({ mode: s.mode, places: places[i]! }))),
  };
}

// A Job Listing's location: its text, then (when the text names no place) the offices it's filed under.
export function parseWithOffices(text: string | null, offices: string[]): ParsedLocation {
  const own = parseLocation(text);
  if (own.places.length > 0) return own;
  const filed = parseLocation(offices.join("; "));
  return { places: filed.places, workMode: own.workMode ?? filed.workMode };
}

// The US-or-remote rule: kept when any of its places is in the US, or is a region with the US in it.
// With no place at all ("Remote", or nothing we can read) it's kept too.
export function isUsOrRemote({ places }: ParsedLocation): boolean {
  return (
    places.length === 0 ||
    places.some((p) => p.country === "US" || US_REGIONS.some((region) => region === p.region))
  );
}

// Splitting -------------------------------------------------------------------

function splitList(text: string): string[] {
  return (
    text
      // "New York OR Chicago" lists two; in "Portland, OR" it's Oregon.
      .replace(/(?<=[a-z]) OR (?=[A-Z][a-z])/g, ";")
      .split(/[;|/•·\n]|\s(?:[Oo]r|[Aa]nd|&|\+)\s/)
      .filter((part) => part.trim())
  );
}

interface Segment {
  names: Name[];
  mode: WorkMode | null;
}

// One name in a segment, with everything it could mean. `text` alone is a name we don't know.
interface Name {
  text: string;
  city?: CityName;
  state?: string;
  // The state, written as two letters, which can mean something else: CA is Canada's code too.
  stateCode?: string;
  country?: string;
  // A province tells us the country, but isn't a place of its own.
  province?: string;
  region?: Region;
}

const MODES: [WorkMode, RegExp][] = [
  ["remote", /\b(remote(ly)?|anywhere|distributed|virtual|work from home|wfh|home[- ]based|telecommute)\b/gi],
  ["hybrid", /\bhybrid\b/gi],
  ["on_site", /\b(on-?site|in[- ](office|person))\b/gi],
];

function readSegment(segment: string): Segment {
  let rest = segment
    .replace(/\bD\.\s?C\.?/g, "DC")
    .replace(/\b(?:[A-Z]\.){2,}/g, (m) => m.replaceAll(".", ""));
  const named: WorkMode[] = [];
  for (const [mode, pattern] of MODES) {
    const without = rest.replace(pattern, ",");
    if (without !== rest) named.push(mode);
    rest = without;
  }
  // "Dallas-Fort Worth" is one name, "US-NYC" two: hyphens split only where that finds more names.
  const whole = namesIn(rest);
  const split = namesIn(rest.replace(/-/g, ","));
  const score = (names: Name[]) => names.reduce((n, name) => n + (isUnknown(name) ? -1 : 2), 0);
  const names = score(split) > score(whole) && whole.some(isUnknown) ? split : whole;
  return { names: namesWithTowns(namesWithGeorgia(names)), mode: named.length === 1 ? named[0]! : null };
}

// "Georgia" is the state, unless beside a city that's only in the country.
function namesWithGeorgia(names: Name[]): Name[] {
  return names.map((name, i) => {
    if (fold(name.text) !== "georgia") return name;
    const near = [names[i - 1], names[i + 1]].flatMap((n) => (n?.city ? [n.city.homes] : []));
    const inCountry = near.some(
      (homes) => homes.some((home) => home.country === "GE") && !homes.some((home) => home.state === "GA"),
    );
    return inCountry ? { text: name.text, country: "GE" } : name;
  });
}

// "Lebanon, NH" is a town, not the country. So is "Victoria, MN", not the Australian state.
function namesWithTowns(names: Name[]): Name[] {
  return names.map((name, i) => {
    const state = names[i + 1]?.stateCode;
    if (!state || !(name.country || name.province) || !isNamesakeTown(name.text, state)) return name;
    return { text: name.text, city: { name: name.text, homes: [{ state, country: "US" }] } };
  });
}

const PIECES = /[,:()[\]–—]|\s-\s|^-|-$/;
// Words around a place's name that aren't part of it.
const NOISE =
  /^(the|in|of|within|from|based|only|all|any|multiple|various|location|locations|office|offices|hq|headquarters|area|metro|metropolitan|greater|region|north|northeast|northwest|south|southeast|southwest|east|west|central|eastern|western|upstate|downtown|city|temp|flexible|field|capital|san|preferred|eligible|timezone|time|zone|state|states|county|\W+|\d+)$/i;
const LONGEST_NAME = 5;

function namesIn(text: string): Name[] {
  const names: Name[] = [];
  for (const piece of text.split(PIECES)) {
    const words = piece.trim().split(/\s+/).filter(Boolean);
    let unknown: string[] = [];
    const endUnknown = () => {
      if (unknown.length > 0) names.push({ text: unknown.join(" ") });
      unknown = [];
    };
    for (let i = 0; i < words.length;) {
      let found: Name | null = null;
      let length = Math.min(LONGEST_NAME, words.length - i);
      // "IN" is Indiana after a town there that shares a country's name: "Brazil, IN".
      const isIndiana = words[i] === "IN" && isNamesakeTown(names.at(-1)?.text ?? "", "IN");
      const noise = !isIndiana && NOISE.test(words[i]!);
      for (; length > 0; length--) {
        // "Central" alone is no city, but "Central Islip" is.
        found = length === 1 && noise ? null : lookUp(words.slice(i, i + length).join(" "));
        if (found) break;
      }
      if (found) {
        endUnknown();
        names.push(found);
      } else if (!noise) unknown.push(words[i]!);
      i += Math.max(1, length);
    }
    endUnknown();
  }
  return names;
}

const isUnknown = (name: Name) => Object.keys(name).length === 1;

function lookUp(text: string): Name | null {
  const key = fold(text);
  const name: Name = { text };
  if (/^[A-Z]{2}$/.test(text)) {
    if (isStateCode(text)) {
      name.state = text;
      name.stateCode = text;
    } else if (PROVINCE_CODES.has(text)) name.province = PROVINCE_CODES.get(text);
    else if (isCountryCode(text)) name.country = text;
  }
  const area = US_AREAS.get(key);
  if (area) name.state = area;
  else if (area === null) name.country = "US";
  if (STATES.has(key)) name.state = STATES.get(key);
  else if (COUNTRIES.has(key)) name.country = COUNTRIES.get(key);
  else if (PROVINCES.has(key)) name.province = PROVINCES.get(key);
  else if (REGIONS.has(key)) name.region = REGIONS.get(key);
  // Two letters are never a city, except SF.
  if (key.length > 2 || key === "sf") name.city = CITY_NAMES.get(key);
  if (!name.city) delete name.city;
  return isUnknown(name) ? null : name;
}

// Meaning ---------------------------------------------------------------------

// What the whole text names, to settle which city an ambiguous name is.
interface Elsewhere {
  states: Set<string>;
  countries: Set<string>;
}

// The countries some names say outright.
function countriesNamed(names: Name[]): string[] {
  return names.flatMap((n) => n.country ?? n.province ?? (n.state && !n.stateCode ? "US" : []));
}

// The countries of cities found in only one: Denver's is the US, London's could be Canada.
function countriesImplied(names: Name[]): string[] {
  return names.flatMap((n) => {
    const countries = new Set(n.city?.homes.map((home) => home.country));
    return countries.size === 1 ? [...countries] : [];
  });
}

function placesIn(names: Name[], elsewhere: Elsewhere): Place[] {
  const countries = new Set(countriesNamed(names));
  const abroad = countries.size > 0 && !countries.has("US");
  // What "CA" or "WA" stands for here: a country, or nothing, when a city or country beside it says so.
  const read = names.flatMap((name): Name[] => {
    const code = name.stateCode;
    if (!code) return [name];
    const homes = names.flatMap((n) => (n.city && !n.state && !n.country ? n.city.homes : []));
    if (homes.some((home) => home.state === code)) return [name];
    const country = isCountryCode(code) && (countries.has(code) || homes.some((h) => h.country === code));
    if (country) return [{ text: name.text, country: code }];
    return abroad ? [] : [name];
  });

  const places: Place[] = [];
  read.forEach((name, i) => {
    const near = [read[i + 1], read[i - 1]].filter((n) => n !== undefined);
    if (isUnknown(name)) {
      // A city too small to know, but whose state or country comes next: "Starbase, TX".
      const next = read[i + 1];
      if (next?.state) places.push({ city: name.text, state: next.state, country: "US" });
      else if (next?.country && next.country !== "US")
        places.push({ city: name.text, country: next.country });
      return;
    }
    if (!name.city) return;
    const inState = name.city.homes.find((home) => near.some((n) => home.state && n.state === home.state));
    // "Washington" and "Georgia" are more than cities: they're one only with their state beside them.
    if ((name.state || name.country || name.province) && !inState) return;
    const state = read[i + 1]?.state;
    const home = inState ?? homeHere(name.city, read, countries, elsewhere);
    // "London, KY": a state right after it that has no city of that name we know of, and nothing else
    // to say it's the city we do know. Not "SF, NY", a list of two.
    const knownHere =
      read.some((n) => n.state && n.state === home.state) || (!home.state && countries.has(home.country));
    if (!inState && state && !read[i + 1]!.city && !knownHere && name.text.length > 3) {
      places.push({ city: name.city.name, state, country: "US" });
    } else places.push({ city: name.city.name, ...home });
  });

  // Then the states, countries and regions that aren't there only to say where a city is.
  for (const name of read) {
    // "Ontario, CA" is the city, not the province.
    if (!name.state && name.city && places.some((p) => p.city === name.city!.name)) continue;
    const { state, region } = name;
    const country = name.country ?? name.province;
    if (state) {
      const isCity = name.city && places.some((p) => p.city === name.city!.name && p.state);
      if (!isCity && !places.some((p) => p.state === state)) places.push({ state, country: "US" });
    } else if (country) {
      if (!places.some((p) => p.country === country)) places.push({ country });
    } else if (region) places.push({ region });
  }
  // "Remote, United States, Texas": the country was only there to say where the state is.
  return places.filter(
    (p) =>
      p.city || p.state || p.region || !places.some((other) => other !== p && other.country === p.country),
  );
}

// Which city of that name: one in a state or country named beside it, then one in a state or country
// named anywhere in the text, then the largest.
function homeHere(city: CityName, names: Name[], countries: Set<string>, elsewhere: Elsewhere): Home {
  return (
    city.homes.find((home) => names.some((n) => n.state && n.state === home.state)) ??
    city.homes.find((home) => countries.has(home.country)) ??
    city.homes.find((home) => names.some((n) => n.country === home.country)) ??
    city.homes.find((home) => home.state && elsewhere.states.has(home.state)) ??
    city.homes.find((home) => elsewhere.countries.has(home.country)) ??
    city.homes[0]!
  );
}

// "Remote" holds for the whole list only when it isn't one choice among offices: "New York or Remote"
// has no one work mode.
function overallMode(segments: { mode: WorkMode | null; places: Place[] }[]): WorkMode | null {
  // "San Francisco, Chicago, Remote" lists offices too, with no more than commas.
  const isList = segments.some((s) => s.mode === "remote" && s.places.filter((p) => p.city).length > 1);
  const modes = new Set(segments.flatMap((s) => s.mode ?? []));
  if (modes.size !== 1 || isList) return null;
  const [mode] = modes;
  const hasPlainOffice = segments.some((s) => s.mode === null && s.places.some((p) => p.city || p.state));
  return hasPlainOffice ? null : mode!;
}

function unique(places: Place[]): Place[] {
  const key = (p: Place) => `${p.city}|${p.state}|${p.country}|${p.region}`;
  return [...new Map(places.map((p) => [key(p), p])).values()];
}
