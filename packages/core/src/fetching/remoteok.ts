import { z } from "zod";
import { checkFormat, type JobSource, type SourceListing } from "./job-source.ts";
import { htmlToText, salaryIn } from "./listing-text.ts";
import { placed } from "./remote-listing.ts";

// RemoteOK's public API: its newest Job Listings, about 100, descriptions included, in one request.
// It asks to be credited (see remoteProviders). https://remoteok.com/api

const jobFormat = z.object({
  id: z.string().min(1),
  url: z.url({ protocol: /^https?$/ }),
  position: z.string().trim().min(1),
  company: z.string().trim().min(1),
  date: z.iso.datetime({ offset: true }),
  location: z.string().nullish(),
  // Dollars a year; 0 when not given.
  salary_min: z.number().nullish(),
  salary_max: z.number().nullish(),
  description: z.string().nullish(),
});
// Its terms come first, then the jobs.
const answerFormat = z.tuple([z.object({ legal: z.string() })], jobFormat);

export const remoteok: JobSource = {
  provider: "remoteok",
  async fetchBoard(client, _board, etag) {
    const reply = await client.getJson("https://remoteok.com/api", { etag });
    if (reply === "not_modified") return reply;
    const [, ...jobs] = checkFormat(answerFormat, reply.body);
    return { listings: jobs.map(toListing), etag: reply.etag };
  },
};

function toListing(job: z.infer<typeof jobFormat>): SourceListing {
  const description = job.description ? withoutReaderNote(htmlToText(mended(job.description))) : null;
  return {
    externalId: job.id,
    url: job.url,
    title: mended(job.position),
    companyName: mended(job.company),
    ...placed(job.location && mended(job.location)),
    description,
    salaryText: yearlyDollars(job.salary_min, job.salary_max) ?? salaryIn(description),
    postedAt: new Date(job.date),
  };
}

// RemoteOK ends every description with a tag made from the reader's network address: no part of the
// job, and different from each machine that fetches it.
const withoutReaderNote = (description: string) =>
  description.replace(/\s*Please mention the word \*\*[^*]*\*\* and tag [\s\S]*$/, "");

// RemoteOK sends UTF-8 read as Latin-1: "Â®" for "®". Turns each such run back.
function mended(text: string): string {
  return text.replace(/[\u0080-\u00ff]{2,}/g, (run) => {
    try {
      return new TextDecoder("utf-8", { fatal: true }).decode(Buffer.from(run, "latin1"));
    } catch {
      return run;
    }
  });
}

function yearlyDollars(min?: number | null, max?: number | null): string | null {
  const amounts = [min, max].flatMap((n) => (n ? `$${n.toLocaleString("en-US")}` : []));
  return [...new Set(amounts)].join(" – ") || null;
}
