import type { HttpFetcher } from "../fetching/source-client.ts";

// What the fake provider answers a board's request with. With an `etag`, a request that names it
// gets "not modified".
export type BoardReply =
  | { json: unknown; etag?: string }
  | { status: number; headers?: Record<string, string>; body?: string }
  | { noAnswer: true };

export interface FakeJobSources {
  fetcher: HttpFetcher;
  // Every request made, in order.
  requests: { board: string; headers: Record<string, string> }[];
  // The most requests there have been at once.
  mostAtOnce: number;
  // What a board answers from now on: each reply once, then the last one every time.
  answer(board: string, ...replies: BoardReply[]): void;
}

const BOARD_IN_URL = /\/(?:boards|v0\/postings|job-board)\/([^/?]+)|\/(remotive|remoteok)\.com\//;

// Stands in for Greenhouse, Lever and Ashby, and for Remotive and RemoteOK, whose boards are "remotive"
// and "remoteok". A board with no answer set is "not found".
// Greenhouse's name for the company on board "acme" is "acme name".
export function createFakeJobSources(): FakeJobSources {
  const answers = new Map<string, BoardReply[]>();
  let now = 0;
  const fake: FakeJobSources = {
    requests: [],
    mostAtOnce: 0,
    answer: (board, ...replies) => void answers.set(board, replies),
    async fetcher(url, { headers }) {
      const [, companyBoard, feed] = BOARD_IN_URL.exec(url)!;
      const board = (companyBoard ?? feed)! + (/\/v1\/boards\/[^/?]+$/.test(url) ? " name" : "");
      fake.requests.push({ board, headers });
      fake.mostAtOnce = Math.max(fake.mostAtOnce, ++now);
      await new Promise((resolve) => setTimeout(resolve, 1));
      now--;
      const replies = answers.get(board) ?? [{ status: 404 }];
      const reply = replies.length > 1 ? replies.shift()! : replies[0]!;
      if ("noAnswer" in reply) throw new TypeError("fetch failed");
      if ("status" in reply) {
        return new Response(reply.body ?? "", { status: reply.status, headers: reply.headers });
      }
      if (reply.etag && headers["if-none-match"] === reply.etag) return new Response(null, { status: 304 });
      return Response.json(reply.json, { headers: reply.etag ? { etag: reply.etag } : {} });
    },
  };
  return fake;
}

// One job as Greenhouse's Job Board API gives it.
export function greenhouseJob(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Engineer ${id}`,
    absolute_url: `https://boards.greenhouse.io/acme/jobs/${id}`,
    location: { name: "Austin, TX" },
    content: "&lt;p&gt;Build things.&lt;/p&gt;",
    first_published: "2026-11-20T09:00:00-05:00",
    updated_at: "2026-11-21T09:00:00-05:00",
    offices: [],
    ...overrides,
  };
}

// One job as Lever's Postings API gives it.
export function leverJob(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    text: `Engineer ${id}`,
    hostedUrl: `https://jobs.lever.co/acme/${id}`,
    createdAt: Date.parse("2026-11-20T14:00:00Z"),
    categories: { location: "Austin, TX", allLocations: ["Austin, TX"] },
    country: "US",
    workplaceType: "unspecified",
    description: "<p>Build things.</p>",
    lists: [],
    additional: "",
    ...overrides,
  };
}

// One job as Remotive's API gives it.
export function remotiveJob(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id,
    url: `https://remotive.com/remote-jobs/software-development/remote-engineer-${id}`,
    title: `Remote Engineer ${id}`,
    company_name: "Larkspur",
    publication_date: "2026-12-08T09:00:00",
    candidate_required_location: "USA",
    salary: "",
    description: "<p>Build things.</p>",
    ...overrides,
  };
}

// One job as Ashby's Job Postings API gives it.
export function ashbyJob(id: string, overrides: Record<string, unknown> = {}) {
  return {
    id,
    title: `Engineer ${id}`,
    jobUrl: `https://jobs.ashbyhq.com/acme/${id}`,
    publishedAt: "2026-11-20T14:00:00.000+00:00",
    isListed: true,
    location: "Austin, TX",
    secondaryLocations: [],
    descriptionHtml: "<p>Build things.</p>",
    ...overrides,
  };
}

// One job as RemoteOK's API gives it.
export function remoteokJob(id: number, overrides: Record<string, unknown> = {}) {
  return {
    id: String(id),
    url: `https://remoteOK.com/remote-jobs/remote-engineer-${id}`,
    position: `Remote Engineer ${id}`,
    company: "Larkspur",
    date: "2026-12-10T09:00:00+00:00",
    location: "US Only",
    salary_min: 0,
    salary_max: 0,
    description: "<p>Build things.</p>",
    ...overrides,
  };
}
