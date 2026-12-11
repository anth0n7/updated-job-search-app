import type { z } from "zod";
import { parseLocation } from "../locations/parse-location.ts";
import { JobSourceError, type SourceListing } from "./job-source.ts";

// What reading Remotive and RemoteOK has in common.

// The answer, when it's in the format expected.
export function inFormat<T>(format: z.ZodType<T>, body: unknown): T {
  const parsed = format.safeParse(body);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0]!;
  throw new JobSourceError("bad_format", `Unexpected ${issue.path.join(".")}: ${issue.code}`);
}

// Where a remote Job Listing is open to. They're all remote, unless it names a place we can't read:
// then its location is left to be checked.
export function placed(text: string | null | undefined): Pick<SourceListing, "locationText" | "location"> {
  const locationText = text?.trim() || null;
  const location = parseLocation(locationText);
  const unread = locationText !== null && location.places.length === 0;
  const workMode = location.workMode ?? (unread ? null : "remote");
  return { locationText, location: { ...location, workMode } };
}
