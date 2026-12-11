import { z } from "zod";
import { parseLocation, type ParsedLocation } from "../locations/parse-location.ts";
import { stateNames } from "../us-states.ts";
import { JobSourceError, type SourceListing } from "./job-source.ts";
import { htmlToText } from "./listing-text.ts";
import type { SourceClient } from "./source-client.ts";
import type { UsaJobsQuery } from "./usajobs-queries.ts";

// USAJobs' Search API, for federal Job Listings. Unlike a company's board it's asked queries, and it
// needs a key. https://developer.usajobs.gov/api-reference/get-api-search

export interface UsaJobsAccess {
  apiKey: string;
  // The address the key was requested with: USAJobs wants it as the User-Agent.
  email: string;
}

// Null when there's no key, and USAJobs is left out of the fetch run.
export function usaJobsFromEnv(): UsaJobsAccess | null {
  const apiKey = process.env.USAJOBS_API_KEY?.trim();
  const email = process.env.USAJOBS_EMAIL?.trim();
  return apiKey && email ? { apiKey, email } : null;
}

// The most results one request can give, and all that's asked for.
export const USAJOBS_NEWEST = 500;

export interface UsaJob {
  agency: string;
  listing: SourceListing & { closesAt: Date };
}

export interface UsaJobsResults {
  jobs: UsaJob[];
  // There were more, and these are the newest.
  newestOnly: boolean;
}

// Dates come with and without a time zone, so only the day is read.
const day = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])/);
const words = z.union([z.string(), z.array(z.string())]).nullish();
const id = z.union([z.string().trim().min(1), z.number()]).transform(String);

const resultsFormat = z.object({
  SearchResult: z.object({
    SearchResultCountAll: z.coerce.number().int(),
    SearchResultItems: z.array(
      z.object({
        MatchedObjectId: id,
        MatchedObjectDescriptor: z
          .object({
            PositionTitle: z.string().trim().min(1),
            PositionURI: z.url({ protocol: /^https?$/ }),
            PositionLocationDisplay: z.string().nullish(),
            PositionLocation: z
              .array(
                z.object({
                  LocationName: z.string(),
                  CountryCode: z.string().nullish(),
                  CountrySubDivisionCode: z.string().nullish(),
                }),
              )
              .nullish(),
            OrganizationName: z.string().trim().min(1),
            QualificationSummary: z.string().nullish(),
            PositionRemuneration: z
              .array(
                z.object({
                  MinimumRange: z.coerce.number().nullish().catch(null),
                  MaximumRange: z.coerce.number().nullish().catch(null),
                  RateIntervalCode: z.string().nullish(),
                  Description: z.string().nullish(),
                }),
              )
              .nullish(),
            PositionStartDate: day,
            PublicationStartDate: day.nullish(),
            PositionEndDate: day.nullish(),
            ApplicationCloseDate: day.nullish(),
            UserArea: z
              .object({
                Details: z
                  .object({
                    JobSummary: words,
                    MajorDuties: words,
                    KeyRequirements: words,
                    Requirements: words,
                    Education: words,
                    // Sent, though the documentation leaves it out.
                    RemoteIndicator: z.boolean().nullish().catch(null),
                  })
                  .nullish(),
              })
              .nullish(),
          })
          .refine((d) => d.ApplicationCloseDate ?? d.PositionEndDate, "no closing date"),
      }),
    ),
  }),
});

type Item = z.infer<typeof resultsFormat>["SearchResult"]["SearchResultItems"][number];
type Descriptor = Item["MatchedObjectDescriptor"];

// The newest results of one query. Throws JobSourceError when they can't be had.
export async function searchUsaJobs(
  client: SourceClient,
  { apiKey, email }: UsaJobsAccess,
  query: UsaJobsQuery,
): Promise<UsaJobsResults> {
  const params = new URLSearchParams({
    ResultsPerPage: String(USAJOBS_NEWEST),
    Page: "1",
    SortField: "opendate",
    SortDirection: "desc",
    Fields: "Full",
  });
  if (query.title) params.set("PositionTitle", query.title);
  if (query.locations.length > 0) params.set("LocationName", query.locations.join(";"));
  if (query.remote) params.set("RemoteIndicator", "True");
  const reply = await client.getJson(`https://data.usajobs.gov/api/Search?${params}`, {
    headers: { "user-agent": email, "authorization-key": apiKey },
  });
  const parsed = resultsFormat.safeParse(reply === "not_modified" ? null : reply.body);
  if (!parsed.success) {
    const issue = parsed.error.issues[0]!;
    throw new JobSourceError("bad_format", `Unexpected ${issue.path.join(".")}: ${issue.code}`);
  }
  const { SearchResultItems, SearchResultCountAll } = parsed.data.SearchResult;
  return { jobs: SearchResultItems.map(toJob), newestOnly: SearchResultCountAll > USAJOBS_NEWEST };
}

function toJob({ MatchedObjectId, MatchedObjectDescriptor: job }: Item): UsaJob {
  // All of them, where PositionLocationDisplay can say only "Multiple Locations". Sorted, so their
  // order changing isn't an edit.
  const named = [...new Set((job.PositionLocation ?? []).map((l) => l.LocationName.trim()))]
    .filter(Boolean)
    .sort();
  return {
    agency: job.OrganizationName,
    listing: {
      externalId: MatchedObjectId,
      url: new URL(job.PositionURI).href,
      title: job.PositionTitle,
      locationText: named.join("; ") || job.PositionLocationDisplay?.trim() || null,
      location: locationOf(job),
      description: descriptionOf(job),
      salaryText: salaryOf(job),
      postedAt: new Date(`${(job.PublicationStartDate ?? job.PositionStartDate).slice(0, 10)}T00:00:00Z`),
      closesAt: endOfDay((job.ApplicationCloseDate ?? job.PositionEndDate)!),
    },
  };
}

// Applications are taken until midnight in Washington, DC: 05:00 UTC, or 04:00 in summer. The later
// of the two, so one never closes early.
function endOfDay(date: string): Date {
  const [year, month, dayOfMonth] = date.slice(0, 10).split("-").map(Number) as [number, number, number];
  return new Date(Date.UTC(year, month - 1, dayOfMonth + 1, 5));
}

const stateCodes = new Map(Object.entries(stateNames).map(([code, name]) => [name, code]));

// Read from the structured fields: "Point Loma Complex, San Diego, California" in "United States".
function locationOf(job: Descriptor): ParsedLocation {
  const listed = job.PositionLocation ?? [];
  const places = listed.flatMap(({ LocationName, CountryCode, CountrySubDivisionCode }) => {
    if (!CountryCode) return parseLocation(LocationName).places;
    const inCountry = parseLocation(CountryCode).places;
    if (!inCountry.some((p) => p.country === "US")) return inCountry;
    const state = stateCodes.get(CountrySubDivisionCode?.trim() ?? "");
    const parts = LocationName.split(",").map((part) => part.trim());
    const city =
      state && parts.length > 1 && parts.at(-1) === stateNames[state as "OH"] ? parts.at(-2) : null;
    return [{ country: "US", ...(state ? { state } : {}), ...(city ? { city } : {}) }];
  });
  const unique = new Map(places.map((p) => [JSON.stringify(p), p]));
  const isRemote =
    job.UserArea?.Details?.RemoteIndicator === true || listed.some((l) => /\bremote\b/i.test(l.LocationName));
  return { places: [...unique.values()], workMode: isRemote ? "remote" : null };
}

// What the job is and what it asks for. How to apply is left out: it names people to contact.
function descriptionOf(job: Descriptor): string | null {
  const details = job.UserArea?.Details;
  const parts: [heading: string, text: string | string[] | null | undefined][] = [
    ["Summary", details?.JobSummary],
    ["Duties", details?.MajorDuties],
    ["Requirements", details?.KeyRequirements],
    ["Conditions", details?.Requirements],
    ["Qualifications", job.QualificationSummary],
    ["Education", details?.Education],
  ];
  const sections = parts.flatMap(([heading, text]) => {
    const body = [text ?? []].flat().map(asText).filter(Boolean).join("\n");
    return body ? `${heading}\n${body}` : [];
  });
  return sections.join("\n\n") || null;
}

// Some of it is HTML, and some is plain text with line breaks.
const asText = (text: string) =>
  htmlToText(/<\/?[a-z][^>]*>/i.test(text) ? text : text.replace(/\r?\n/g, "<br>"));

const PERIODS: Record<string, string> = { PA: "per year", PH: "per hour" };

function salaryOf(job: Descriptor): string | null {
  const [pay] = job.PositionRemuneration ?? [];
  const low = pay?.MinimumRange;
  const high = pay?.MaximumRange;
  if (!pay || !high) return null;
  const range = low && low !== high ? `${dollars(low)} - ${dollars(high)}` : dollars(high);
  const period = PERIODS[pay.RateIntervalCode ?? ""] ?? pay.Description?.toLowerCase();
  return period ? `${range} ${period}` : range;
}

const dollars = (n: number) =>
  `$${n.toLocaleString("en-US", { minimumFractionDigits: Number.isInteger(n) ? 0 : 2, maximumFractionDigits: 2 })}`;
