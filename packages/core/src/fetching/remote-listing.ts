import { parseLocation } from "../locations/parse-location.ts";
import type { SourceListing } from "./job-source.ts";

// What reading Remotive and RemoteOK has in common.

// Where a remote Job Listing is open to. They're all remote, unless it names a place we can't read:
// then its location is left to be checked.
export function placed(text: string | null | undefined): Pick<SourceListing, "locationText" | "location"> {
  const locationText = text?.trim() || null;
  const location = parseLocation(locationText);
  const unread = locationText !== null && location.places.length === 0;
  const workMode = location.workMode ?? (unread ? null : "remote");
  return { locationText, location: { ...location, workMode } };
}
