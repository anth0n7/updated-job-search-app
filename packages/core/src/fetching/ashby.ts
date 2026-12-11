import { z } from "zod";
import { parseLocation, type ParsedLocation, type WorkMode } from "../locations/parse-location.ts";
import { checkFormat, type JobSource, type SourceListing } from "./job-source.ts";
import { htmlToText, salaryIn } from "./listing-text.ts";

// Ashby's public Job Postings API. One request gives a whole board, descriptions included.
// https://developers.ashbyhq.com/docs/public-job-posting-api

const placeFormat = z.object({
  location: z.string().nullish(),
  address: z
    .object({
      postalAddress: z
        .object({
          addressLocality: z.string().nullish(),
          addressRegion: z.string().nullish(),
          addressCountry: z.string().nullish(),
        })
        .nullish(),
    })
    .nullish(),
});

const boardFormat = z.object({
  jobs: z.array(
    placeFormat.extend({
      id: z.string().min(1),
      title: z.string().trim().min(1),
      jobUrl: z.url({ protocol: /^https?$/ }),
      publishedAt: z.iso.datetime({ offset: true }),
      // False for one that's open only to people given its link.
      isListed: z.boolean().nullish(),
      secondaryLocations: z.array(placeFormat).nullish(),
      workplaceType: z.string().nullish(),
      isRemote: z.boolean().nullish(),
      descriptionHtml: z.string().nullish(),
      shouldDisplayCompensationOnJobPostings: z.boolean().nullish(),
      compensation: z.object({ scrapeableCompensationSalarySummary: z.string().nullish() }).nullish(),
    }),
  ),
});

type AshbyPlace = z.infer<typeof placeFormat>;
type AshbyJob = z.infer<typeof boardFormat>["jobs"][number];

export const ashby: JobSource = {
  provider: "ashby",
  async fetchBoard(client, board, etag) {
    const url = `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(board)}?includeCompensation=true`;
    const reply = await client.getJson(url, { etag });
    if (reply === "not_modified") return reply;
    const { jobs } = checkFormat(boardFormat, reply.body);
    return { listings: jobs.filter((job) => job.isListed !== false).map(toListing), etag: reply.etag };
  },
};

function toListing(job: AshbyJob): SourceListing {
  const listedIn: AshbyPlace[] = [job, ...(job.secondaryLocations ?? [])];
  const description = job.descriptionHtml ? htmlToText(job.descriptionHtml) : null;
  const showsPay = job.shouldDisplayCompensationOnJobPostings !== false;
  return {
    externalId: job.id,
    url: job.jobUrl,
    title: job.title,
    locationText: listedIn.flatMap((place) => place.location?.trim() || []).join("; ") || null,
    location: locationOf(job, listedIn),
    description,
    salaryText: (showsPay && job.compensation?.scrapeableCompensationSalarySummary) || salaryIn(description),
    postedAt: new Date(job.publishedAt),
  };
}

const WORK_MODES: Record<string, WorkMode> = { Remote: "remote", Hybrid: "hybrid", OnSite: "on_site" };

function locationOf(job: AshbyJob, listedIn: AshbyPlace[]): ParsedLocation {
  const { places, workMode } = parseLocation(listedIn.map(placeText).join("; "));
  // `isRemote` is also true of hybrid ones, so it's only asked when there's no workplaceType.
  const stated = WORK_MODES[job.workplaceType ?? ""] ?? (job.isRemote ? "remote" : null);
  return { places, workMode: stated ?? workMode };
}

// A location's own name, or its address when the name isn't a place: "HQ".
function placeText({ location, address }: AshbyPlace): string {
  const { addressLocality, addressRegion, addressCountry } = address?.postalAddress ?? {};
  const full = [addressLocality, addressRegion, addressCountry].filter(Boolean).join(", ");
  const namesPlace = parseLocation(location ?? null).places.length > 0;
  return namesPlace || !full ? (location ?? "") : `${location ?? ""} (${full})`;
}
