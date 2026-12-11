import { z } from "zod";
import { parseLocation, type ParsedLocation, type WorkMode } from "../locations/parse-location.ts";
import { checkFormat, type JobSource, type SourceListing } from "./job-source.ts";
import { htmlToText, salaryIn } from "./listing-text.ts";

// Lever's public Postings API. One request gives a whole board, descriptions included.
// https://github.com/lever/postings-api

const boardFormat = z.array(
  z.object({
    id: z.string().min(1),
    text: z.string().trim().min(1),
    hostedUrl: z.url({ protocol: /^https?$/ }),
    createdAt: z.number(),
    categories: z.object({
      location: z.string().nullish(),
      // Every place it's listed in, `location` included.
      allLocations: z.array(z.string()).nullish(),
    }),
    // Two letters: "US".
    country: z.string().nullish(),
    workplaceType: z.string().nullish(),
    // HTML: the description, then sections with a heading and bullets, then closing words.
    description: z.string().nullish(),
    lists: z.array(z.object({ text: z.string(), content: z.string() })).nullish(),
    additional: z.string().nullish(),
    salaryDescription: z.string().nullish(),
    salaryRange: z
      .object({
        min: z.number().nullish(),
        max: z.number().nullish(),
        currency: z.string().nullish(),
        interval: z.string().nullish(),
      })
      .nullish(),
  }),
);

type LeverJob = z.infer<typeof boardFormat>[number];

export const lever: JobSource = {
  provider: "lever",
  async fetchBoard(client, board, etag) {
    const url = `https://api.lever.co/v0/postings/${encodeURIComponent(board)}?mode=json`;
    const reply = await client.getJson(url, { etag });
    if (reply === "not_modified") return reply;
    return { listings: checkFormat(boardFormat, reply.body).map(toListing), etag: reply.etag };
  },
};

function toListing(job: LeverJob): SourceListing {
  const { location, allLocations } = job.categories;
  const locations = allLocations?.length ? allLocations : location ? [location] : [];
  const description = descriptionOf(job);
  return {
    externalId: job.id,
    url: job.hostedUrl,
    title: job.text,
    locationText: locations.join("; ").trim() || null,
    location: locationOf(job, locations),
    description,
    salaryText: salaryRangeText(job.salaryRange) ?? salaryIn(description),
    postedAt: new Date(job.createdAt),
  };
}

const WORK_MODES: Record<string, WorkMode> = { remote: "remote", hybrid: "hybrid", onsite: "on_site" };

function locationOf(job: LeverJob, locations: string[]): ParsedLocation {
  const { places, workMode } = parseLocation(locations.join("; "));
  const country = job.country ? [{ country: job.country }] : [];
  return {
    places: places.length > 0 ? places : country,
    workMode: WORK_MODES[job.workplaceType ?? ""] ?? workMode,
  };
}

function descriptionOf(job: LeverJob): string | null {
  const sections = (job.lists ?? []).map(({ text, content }) => `<h3>${text}</h3><ul>${content}</ul>`);
  const html = [job.description, ...sections, job.salaryDescription, job.additional];
  return htmlToText(html.map((part) => `<div>${part ?? ""}</div>`).join("")) || null;
}

const INTERVALS: Record<string, string> = {
  "per-year-salary": " per year",
  "per-month-salary": " per month",
  "per-week-salary": " per week",
  "per-day-wage": " per day",
  "per-hour-wage": " per hour",
};

// "$150,000 - $180,000 per year".
function salaryRangeText(range: LeverJob["salaryRange"]): string | null {
  if (!range?.min) return null;
  const { min, max, currency } = range;
  const symbol = currency === "USD" ? "$" : currency ? `${currency} ` : "";
  const amount = (n: number) => symbol + n.toLocaleString("en-US");
  const amounts = max && max !== min ? `${amount(min)} - ${amount(max)}` : amount(min);
  return amounts + (INTERVALS[range.interval ?? ""] ?? "");
}
