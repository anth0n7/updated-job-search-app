import type { ParsedLocation } from "./parse-location.ts";
import { US_REGIONS, type Place } from "./place-names.ts";

// Whether two parsed locations could be of the same job: "Austin, TX" and "Texas" could, "Austin" and
// "Remote" couldn't. One that names no place fits otherwise.
export function compatibleLocations(a: ParsedLocation, b: ParsedLocation): boolean {
  if (isRemote(a) && isInOffice(b)) return false;
  if (isRemote(b) && isInOffice(a)) return false;
  if (a.places.length === 0 || b.places.length === 0) return true;
  return a.places.some((here) => b.places.some((there) => overlap(here, there)));
}

const isRemote = (location: ParsedLocation) => location.workMode === "remote";

// Without a work mode, a city means an office there.
const isInOffice = ({ workMode, places }: ParsedLocation) =>
  workMode === null ? places.some((p) => p.city) : workMode !== "remote";

// Whether one place is, or is inside, the other.
function overlap(a: Place, b: Place): boolean {
  if (a.region || b.region) {
    if (a.region === "worldwide" || b.region === "worldwide" || a.region === b.region) return true;
    const [region, place] = a.region ? [a.region, b] : [b.region, a];
    return place.country === "US" && US_REGIONS.some((r) => r === region);
  }
  const agree = (x: string | undefined, y: string | undefined) => !x || !y || x === y;
  return a.country === b.country && agree(a.state, b.state) && agree(a.city, b.city);
}
