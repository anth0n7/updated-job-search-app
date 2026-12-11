import type { Clock } from "../clock.ts";
import { JobSourceError } from "./job-source.ts";

// How adapters reach a provider: a JSON GET that asks "has it changed?", retries twice, and does as
// it's told when the provider says to try later. One client per provider.

// `fetch`, or the tests' fake of it.
export type HttpFetcher = (
  url: string,
  init: { headers: Record<string, string>; signal: AbortSignal },
) => Promise<Response>;

export interface SourceClientDeps {
  fetcher: HttpFetcher;
  clock: Clock;
  wait: (ms: number) => Promise<void>;
}

export type SourceReply = "not_modified" | { body: unknown; etag: string | null };

export interface SourceClient {
  getJson(
    url: string,
    options?: { etag?: string | null; headers?: Record<string, string> },
  ): Promise<SourceReply>;
}

const RETRY_WAITS_MS = [2_000, 10_000];
// Told to wait longer than this, the rest of the provider's boards are left for the next run.
const LONGEST_WAIT_MS = 60_000;
const TIMEOUT_MS = 60_000;

export function createSourceClient({ fetcher, clock, wait }: SourceClientDeps): SourceClient {
  // Until when the provider has asked for no requests.
  let tryLaterUntil = 0;

  async function waitOutTryLater() {
    const ms = tryLaterUntil - clock.now().getTime();
    if (ms > LONGEST_WAIT_MS) throw new JobSourceError("try_later", "Asked to try later");
    if (ms > 0) await wait(ms);
  }

  async function attempt(url: string, headers: Record<string, string>): Promise<SourceReply> {
    let response: Response;
    let text: string;
    try {
      response = await fetcher(url, { headers, signal: AbortSignal.timeout(TIMEOUT_MS) });
      text = response.status === 200 ? await response.text() : "";
    } catch {
      throw new JobSourceError("unreachable", "No answer");
    }
    if (response.status === 304) return "not_modified";
    if (response.status === 404 || response.status === 410) {
      throw new JobSourceError("not_found", `Not found (HTTP ${response.status})`);
    }
    if (response.status === 429 || response.status === 503) {
      const until = retryAfter(response.headers.get("retry-after"), clock.now());
      if (until) tryLaterUntil = Math.max(tryLaterUntil, until);
    }
    if (response.status !== 200) {
      throw new JobSourceError(
        response.status === 429 ? "try_later" : "unreachable",
        `HTTP ${response.status}`,
      );
    }
    try {
      return { body: JSON.parse(text) as unknown, etag: response.headers.get("etag") };
    } catch {
      throw new JobSourceError("bad_format", "Not JSON");
    }
  }

  return {
    async getJson(url, { etag, headers = {} } = {}) {
      const sent = {
        accept: "application/json",
        "user-agent": "Ardua job search",
        ...(etag ? { "if-none-match": etag } : {}),
        ...headers,
      };
      for (let tries = 0; ; tries++) {
        await waitOutTryLater();
        try {
          return await attempt(url, sent);
        } catch (err) {
          const retriable =
            err instanceof JobSourceError && ["try_later", "unreachable"].includes(err.reason);
          const pause = RETRY_WAITS_MS[tries];
          if (!retriable || pause === undefined) throw err;
          // A "try later" that names a time is waited out instead, at the top of the loop.
          if (tryLaterUntil <= clock.now().getTime()) await wait(pause);
        }
      }
    },
  };
}

// For when someone is waiting: gives up after `timeoutMs`, and doesn't try again.
export function createImpatientClient(
  { fetcher, clock }: Pick<SourceClientDeps, "fetcher" | "clock">,
  timeoutMs: number,
): SourceClient {
  return createSourceClient({
    fetcher: (url, init) => fetcher(url, { ...init, signal: AbortSignal.timeout(timeoutMs) }),
    clock,
    wait: () => Promise.reject(new JobSourceError("unreachable", "No answer")),
  });
}

// The Retry-After header: seconds, or a date. As a time in milliseconds.
function retryAfter(header: string | null, now: Date): number | null {
  if (!header) return null;
  if (/^\d+$/.test(header.trim())) return now.getTime() + Number(header) * 1000;
  const date = Date.parse(header);
  return Number.isNaN(date) ? null : date;
}
