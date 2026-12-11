import type { BoardProvider, RemoteProvider } from "@ardua/shared";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/client.ts";
import { ashby } from "./ashby.ts";
import { recordNotFound } from "./dead-boards.ts";
import { greenhouse } from "./greenhouse.ts";
import { remoteok } from "./remoteok.ts";
import { remotive } from "./remotive.ts";
import { JobSourceError, type JobSource } from "./job-source.ts";
import { lever } from "./lever.ts";
import { saveBoard, type BoardCounts, type WatchedCompany } from "./save-board.ts";
import type { SourceClient } from "./source-client.ts";

export const JOB_SOURCES: Record<BoardProvider | RemoteProvider, JobSource> = {
  greenhouse,
  lever,
  ashby,
  remotive,
  remoteok,
};

export type CompanyFetch = BoardCounts & {
  outcome: "fetched" | "not_modified" | "failed";
  error: string | null;
};

const NOTHING: BoardCounts = { found: 0, new: 0, changed: 0, closed: 0 };

// Fetches one Watched Company's board and saves it. A board that can't be had is an outcome, and its
// Job Listings are left as they were; only a failure to save throws.
export async function fetchCompany(
  { db, clock, client }: { db: Database; clock: Clock; client: SourceClient },
  company: WatchedCompany,
): Promise<CompanyFetch> {
  try {
    const source = JOB_SOURCES[company.provider];
    const fetched = await source.fetchBoard(client, company.board, company.etag);
    const counts = await saveBoard(db, company.id, fetched, clock.now());
    return { ...counts, outcome: fetched === "not_modified" ? "not_modified" : "fetched", error: null };
  } catch (err) {
    if (!(err instanceof JobSourceError)) throw err;
    if (err.reason === "not_found") {
      const { dead, closed } = await recordNotFound(db, company, clock.now());
      if (dead) return { ...NOTHING, closed, outcome: "failed", error: "Not found for 3 days: now inactive" };
    }
    return { ...NOTHING, outcome: "failed", error: err.message };
  }
}
