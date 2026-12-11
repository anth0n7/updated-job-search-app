import { z } from "zod";
import { checkFormat, type JobSource, type SourceListing } from "./job-source.ts";
import { htmlToText, salaryIn } from "./listing-text.ts";
import { placed } from "./remote-listing.ts";

// Remotive's public API: every Job Listing it gives away, descriptions included, in one request. It
// asks for at most four requests a day, and to be credited (see remoteProviders).
// https://github.com/remotive-com/remote-jobs-api

const answerFormat = z.object({
  jobs: z.array(
    z.object({
      id: z.number(),
      url: z.url({ protocol: /^https?$/ }),
      title: z.string().trim().min(1),
      company_name: z.string().trim().min(1),
      // UTC, without saying so.
      publication_date: z.iso.datetime({ local: true, offset: true }),
      candidate_required_location: z.string().nullish(),
      salary: z.string().nullish(),
      description: z.string().nullish(),
    }),
  ),
});

export const remotive: JobSource = {
  provider: "remotive",
  async fetchBoard(client, _board, etag) {
    const reply = await client.getJson("https://remotive.com/api/remote-jobs", { etag });
    if (reply === "not_modified") return reply;
    return { listings: checkFormat(answerFormat, reply.body).jobs.map(toListing), etag: reply.etag };
  },
};

function toListing(job: z.infer<typeof answerFormat>["jobs"][number]): SourceListing {
  const description = job.description ? htmlToText(job.description) : null;
  const hasZone = /(Z|[+-]\d\d:\d\d)$/.test(job.publication_date);
  return {
    externalId: String(job.id),
    url: job.url,
    title: job.title,
    companyName: job.company_name,
    ...placed(job.candidate_required_location),
    description,
    salaryText: job.salary?.trim() || salaryIn(description),
    postedAt: new Date(hasZone ? job.publication_date : `${job.publication_date}Z`),
  };
}
