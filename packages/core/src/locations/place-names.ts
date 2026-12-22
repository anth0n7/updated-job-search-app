import { stateNames } from "../us-states.ts";
import { CITIES } from "./cities.ts";

// The place names the location parser knows. Every name is looked up folded (see `fold`).

// Lowercase, no accents or full stops: "Zürich" and "ZURICH", "St. Louis" and "Saint Louis" are the same.
export const fold = (text: string): string =>
  text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[.'’]/g, "")
    .replace(/\bsaint\b/g, "st")
    .replace(/\bfort\b/g, "ft")
    .trim();

// Regions wider than a country. Someone in the US can work in the first three.
export const US_REGIONS = ["worldwide", "north_america", "americas"] as const;
export const OTHER_REGIONS = ["europe", "emea", "apac", "latam", "africa", "middle_east"] as const;
export type Region = (typeof US_REGIONS)[number] | (typeof OTHER_REGIONS)[number];

// A place: a city with its state or country, a state, a country, or a region. A US place always has
// country "US"; `state` is only ever a US state.
export interface Place {
  city?: string;
  state?: string;
  country?: string;
  region?: Region;
}

export const REGIONS = new Map<string, Region>(
  Object.entries({
    worldwide: "worldwide", global: "worldwide", globally: "worldwide", "anywhere in the world": "worldwide",
    "north america": "north_america", northam: "north_america", noram: "north_america",
    americas: "americas", amer: "americas", europe: "europe", eu: "europe", "european union": "europe",
    eea: "europe", nordics: "europe", benelux: "europe", dach: "europe", emea: "emea", apac: "apac",
    apj: "apac", asia: "apac", "asia pacific": "apac", "asia-pacific": "apac", "southeast asia": "apac",
    anz: "apac", oceania: "apac", latam: "latam", "latin america": "latam", "south america": "latam",
    "central america": "latam", africa: "africa", "middle east": "middle_east", mena: "middle_east",
  } satisfies Record<string, Region>),
); // prettier-ignore

// US states -------------------------------------------------------------------

export const STATES = new Map<string, string>([
  ...Object.entries(stateNames).map(([code, name]): [string, string] => [fold(name), code]),
  ["washington dc", "DC"],
  ["washington district of columbia", "DC"],
]);
export const isStateCode = (text: string): boolean => Object.hasOwn(stateNames, text);

// US areas people name in place of a city or state: the state when it's one, or null for a wider area.
export const US_AREAS = new Map<string, string | null>(
  Object.entries({
    "bay area": "CA", "sf bay area": "CA", "san francisco bay area": "CA", "silicon valley": "CA",
    socal: "CA", norcal: "CA", "southern california": "CA", "northern california": "CA",
    dfw: "TX", "dallas-ft worth": "TX", "dallas ft worth": "TX", "research triangle": "NC", "twin cities": "MN",
    "long island": "NY", "west coast": null, "east coast": null, midwest: null, "pacific northwest": null,
    "new england": null, nationwide: null, conus: null, "lower 48": null, "tri-state": null,
  }),
); // prettier-ignore

// Countries -------------------------------------------------------------------

const COUNTRY_CODES =
  "AD AE AF AG AL AM AO AR AT AU AZ BA BB BD BE BF BG BH BI BJ BN BO BR BS BT BW BY BZ CA CD CF CG CH CI CL CM " +
  "CN CO CR CU CV CY CZ DE DJ DK DM DO DZ EC EE EG ER ES ET FI FJ FR GA GB GD GE GH GM GN GQ GR GT GW GY HK HN " +
  "HR HT HU ID IE IL IN IQ IR IS IT JM JO JP KE KG KH KM KR KW KY KZ LA LB LI LK LR LS LT LU LV LY MA MC MD ME " +
  "MG MK ML MM MN MO MR MT MU MV MW MX MY MZ NA NE NG NI NL NO NP NZ OM PA PE PG PH PK PL PR PS PT PY QA RO RS " +
  "RU RW SA SC SD SE SG SI SK SL SN SO SR SS SV SY SZ TD TG TH TJ TL TM TN TO TR TT TW TZ UA UG US UY UZ VE VN " +
  "YE ZA ZM ZW";
const codes = COUNTRY_CODES.split(" ");
export const isCountryCode = (text: string): boolean => codes.includes(text);

const countryName = new Intl.DisplayNames("en", { type: "region" });
export const COUNTRIES = new Map<string, string>([
  ...codes.map((code): [string, string] => [fold(countryName.of(code)!), code]),
  ...Object.entries({
    us: "US", usa: "US", "united states of america": "US", america: "US", "the states": "US", "continental us": "US",
    uk: "GB", england: "GB", scotland: "GB", wales: "GB", "northern ireland": "GB", "great britain": "GB",
    britain: "GB", uae: "AE", holland: "NL", "the netherlands": "NL", "republic of ireland": "IE", "czech republic": "CZ", korea: "KR",
    "republic of korea": "KR", "hong kong": "HK", "hong kong sar": "HK", macau: "MO", turkey: "TR",
    "puerto rico": "PR", "bosnia": "BA", "ivory coast": "CI", burma: "MM", palestine: "PS",
    "viet nam": "VN", "ksa": "SA",
  }),
]); // prettier-ignore

// Provinces and states of other countries that listings name without the country.
export const PROVINCES = new Map<string, string>(
  Object.entries({
    CA: "ontario,quebec,british columbia,alberta,manitoba,saskatchewan,nova scotia,new brunswick,newfoundland",
    AU: "new south wales,nsw,victoria,queensland,qld,western australia,south australia,tasmania,australian capital territory",
    IN: "karnataka,maharashtra,telangana,tamil nadu,haryana,kerala,uttar pradesh",
  }).flatMap(([country, names]) => names.split(",").map((name): [string, string] => [name, country])),
); // prettier-ignore
// Read only in capitals.
export const PROVINCE_CODES = new Map(
  "ON QC BC AB MB SK NS NB".split(" ").map((code): [string, string] => [code, "CA"]),
);

// US towns that share a country's or a province's name, by state: every one of 500 people or more, from
// GeoNames' cities500.txt, except Ontario, CA, which is among CITIES.
const NAMESAKE_TOWNS = new Map<string, string>(
  Object.entries({
    andorra: "PA", angola: "IN NY", belgium: "WI", bolivia: "NC", brazil: "IN", china: "TX ME", cuba: "MO IL NY NM",
    denmark: "SC ME WI", egypt: "AL PA", england: "AR", greece: "NY", grenada: "MS",
    holland: "AR IN TX MA MI NY OH VT", italy: "TX", jamaica: "NY VT", jordan: "MN NY MT",
    lebanon: "IL KY MO OH TN VA IN ME NH NJ PA OR", malta: "OH IL MT", mexico: "MO IN ME NY", morocco: "IN",
    "new brunswick": "NJ", norway: "IA ME MI", ontario: "NY OH WI OR", palestine: "AR IL TX", panama: "OK",
    peru: "IL IN MA ME NE NY", poland: "ME OH", russia: "OH", scotland: "PA SD", sudan: "TX",
    victoria: "KS TX VA MN", wales: "MA WI",
  }),
); // prettier-ignore
export const isNamesakeTown = (name: string, state: string): boolean =>
  !!NAMESAKE_TOWNS.get(fold(name))?.split(" ").includes(state);

// Cities ----------------------------------------------------------------------

// Where a city may be: a US state or another country.
export type Home = { state: string; country: "US" } | { state?: undefined; country: string };
export interface CityName {
  name: string;
  // Largest city first.
  homes: Home[];
}

function homeOf(code: string): Home {
  return code.startsWith("US-") ? { state: code.slice(3), country: "US" } : { country: code };
}

function readCities(): Map<string, CityName> {
  const cities = new Map<string, CityName>();
  for (const entry of CITIES.split(";")) {
    const [name, home] = entry.split(":") as [string, string];
    const key = fold(name);
    const known = cities.get(key);
    if (known) known.homes.push(homeOf(home));
    else cities.set(key, { name, homes: [homeOf(home)] });
  }
  const others =
    "new york=New York:US-NY;new york city=New York:US-NY;nyc=New York:US-NY;sf=San Francisco:US-CA;sea=Seattle:US-WA;chi=Chicago:US-IL;" +
    "atl=Atlanta:US-GA;philly=Philadelphia:US-PA;st pete=St. Petersburg:US-FL;" +
    "bangalore=Bengaluru:IN;gurgaon=Gurugram:IN;bombay=Mumbai:IN;zurich=Zurich:CH;munich=Munich:DE;" +
    "frankfurt=Frankfurt:DE;cdmx=Mexico City:MX;cologne=Cologne:DE;geneva=Geneva:CH;montreal=Montreal:CA;saigon=Ho Chi Minh City:VN;" +
    "dublin=Dublin:IE;cambridge=Cambridge:US-MA;luxembourg city=Luxembourg:LU;washington=Washington:US-DC";
  for (const entry of others.split(";")) {
    const [key, name, home] = entry.split(/[=:]/) as [string, string, string];
    const homes = (cities.get(key)?.homes ?? []).filter(
      (h) => (h.state ? `US-${h.state}` : h.country) !== home,
    );
    cities.set(key, { name, homes: [homeOf(home), ...homes] });
  }
  return cities;
}

export const CITY_NAMES = readCities();
