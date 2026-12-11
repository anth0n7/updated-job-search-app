import { z } from "zod";
import { parseWithOffices } from "../locations/parse-location.ts";
import { JobSourceError, type JobSource, type SourceListing } from "./job-source.ts";
import { htmlToText, salaryIn } from "./listing-text.ts";

// Greenhouse's public Job Board API. One request gives a whole board, descriptions included.
// https://developers.greenhouse.io/job-board.html

const boardFormat = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      title: z.string().trim().min(1),
      absolute_url: z.url({ protocol: /^https?$/ }),
      location: z.object({ name: z.string().nullable() }).nullish(),
      // HTML, itself escaped as HTML.
      content: z.string().nullish(),
      first_published: z.iso.datetime({ offset: true }).nullish(),
      updated_at: z.iso.datetime({ offset: true }),
      offices: z.array(z.object({ name: z.string().nullable(), location: z.string().nullish() })).nullish(),
    }),
  ),
});

type GreenhouseJob = z.infer<typeof boardFormat>["jobs"][number];

export const greenhouse: JobSource = {
  provider: "greenhouse",
  async fetchBoard(client, board, etag) {
    const url = `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(board)}/jobs?content=true`;
    const reply = await client.getJson(url, { etag });
    if (reply === "not_modified") return reply;
    const parsed = boardFormat.safeParse(reply.body);
    if (!parsed.success) {
      const issue = parsed.error.issues[0]!;
      throw new JobSourceError("bad_format", `Unexpected ${issue.path.join(".")}: ${issue.code}`);
    }
    return { listings: parsed.data.jobs.map(toListing), etag: reply.etag };
  },
};

function toListing(job: GreenhouseJob): SourceListing {
  const locationText = job.location?.name?.trim() || null;
  const offices = (job.offices ?? []).flatMap((office) => office.location || office.name || []);
  const description = job.content ? htmlToText(htmlToText(job.content)) : null;
  return {
    externalId: String(job.id),
    url: job.absolute_url,
    title: job.title,
    locationText,
    location: parseWithOffices(locationText, offices),
    description,
    salaryText: salaryIn(description),
    postedAt: new Date(job.first_published ?? job.updated_at),
  };
}
