import type { Provider } from "@ardua/shared";
import type { z } from "zod";
import type { ParsedLocation } from "../locations/parse-location.ts";
import type { SourceClient } from "./source-client.ts";

// What every Job Source adapter looks like: one per provider, turning that provider's data into
// Job Listings in one shape. An adapter only fetches and reads; saving is the same for all of them.

export interface JobSource {
  provider: Provider;
  // Every Job Listing on one board, wherever it is, or "not_modified" when the board hasn't changed
  // since `etag`. Throws JobSourceError when it can't be had, including when the data isn't in the
  // format expected.
  fetchBoard(client: SourceClient, board: string, etag: string | null): Promise<BoardFetch>;
}

export type BoardFetch = "not_modified" | { listings: SourceListing[]; etag: string | null };

export interface SourceListing {
  // The provider's own id for it, unique on its board, and its page there.
  externalId: string;
  url: string;
  // Listings on one board that share this are one job listed once per city, kept as one Job Listing.
  groupId?: string | null;
  title: string;
  // Whose it is, from a Job Source that lists many companies' Job Listings.
  companyName?: string;
  // The Job Source's own words for where it is, and what the location parser made of them.
  locationText: string | null;
  location: ParsedLocation;
  // Plain text; null when the source gives none.
  description: string | null;
  salaryText: string | null;
  postedAt: Date;
  // When it says it closes, for a Job Source that does.
  closesAt?: Date;
}

export class JobSourceError extends Error {
  readonly reason: "not_found" | "try_later" | "unreachable" | "bad_format";
  constructor(reason: JobSourceError["reason"], detail: string) {
    super(detail);
    this.name = "JobSourceError";
    this.reason = reason;
  }
}

// A provider's data in the format expected of it, or a JobSourceError saying what's wrong.
export function checkFormat<T>(format: z.ZodType<T>, body: unknown): T {
  const parsed = format.safeParse(body);
  if (parsed.success) return parsed.data;
  const issue = parsed.error.issues[0]!;
  throw new JobSourceError("bad_format", `Unexpected ${issue.path.join(".")}: ${issue.code}`);
}
