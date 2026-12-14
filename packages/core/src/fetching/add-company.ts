import {
  boardProviders,
  COMPANIES_PER_MONTH,
  COMPANY_LIMITS,
  MAX_ACTIVE_COMPANIES,
  type AddCompanyRequest,
  type BoardProvider,
  type FindCompanyResponse,
  type FoundBoard,
  type WatchedCompaniesResponse,
} from "@ardua/shared";
import { and, asc, eq, gte, isNotNull, sql } from "drizzle-orm";
import type { Clock } from "../clock.ts";
import type { Database, Tx } from "../db/client.ts";
import { users, watchedCompanies } from "../db/schema.ts";
import type { Viewer } from "../viewer.ts";
import { takeTurnsSaving } from "./closing.ts";
import { stopWatching } from "./dead-boards.ts";
import { JOB_SOURCES } from "./fetch-company.ts";
import { greenhouseCompanyName } from "./greenhouse.ts";
import { JobSourceError, type BoardFetch } from "./job-source.ts";
import { saveBoard, usOrRemote } from "./save-board.ts";
import { createImpatientClient, type HttpFetcher, type SourceClient } from "./source-client.ts";

// Users adding Watched Companies. They're shared: one User adding a company brings its Job Listings
// to everyone. So there are limits, the name of whoever added it isn't shown, and only the owner
// removes one.

export interface AddCompanyDeps {
  db: Database;
  clock: Clock;
  // Null where Job Sources can't be reached.
  fetcher: HttpFetcher | null;
}

export type AddCompanyRefusal = "not_in_demo" | "monthly_limit" | "full" | "unavailable" | "too_many_lookups";
type Refused = { ok: false; refusal: AddCompanyRefusal };

// Someone is waiting.
const TIMEOUT_MS = 15_000;
// A lookup by name fetches up to six whole boards.
export const LOOKUPS_PER_HOUR = 20;
const HOUR_MS = 60 * 60 * 1000;
const SAMPLES = 3;

export async function listWatchedCompanies(
  db: Database,
  viewer: Viewer,
  now: Date,
): Promise<WatchedCompaniesResponse> {
  const companies = await db
    .select({
      id: watchedCompanies.id,
      companyName: watchedCompanies.companyName,
      provider: watchedCompanies.provider,
    })
    .from(watchedCompanies)
    .where(eq(watchedCompanies.status, "active"))
    .orderBy(asc(sql`lower(${watchedCompanies.companyName})`));
  const refused = await whyRefused(db, viewer, now);
  const additionsLeft = refused ? 0 : COMPANIES_PER_MONTH - (await addedThisMonth(db, viewer, now));
  return { companies, additionsLeft };
}

const addedThisMonth = (db: Database | Tx, viewer: Viewer, now: Date) =>
  db.$count(
    watchedCompanies,
    and(
      eq(watchedCompanies.addedByUserId, viewer.userId),
      gte(watchedCompanies.addedAt, new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()))),
    ),
  );

async function whyRefused(db: Database | Tx, viewer: Viewer, now: Date): Promise<AddCompanyRefusal | null> {
  if (viewer.kind === "demo") return "not_in_demo";
  if ((await addedThisMonth(db, viewer, now)) >= COMPANIES_PER_MONTH) return "monthly_limit";
  const active = await db.$count(watchedCompanies, eq(watchedCompanies.status, "active"));
  return active >= MAX_ACTIVE_COMPANIES ? "full" : null;
}

// Counts one more lookup, unless the User has had LOOKUPS_PER_HOUR in the hour since their first.
// In one statement, so lookups at once can't pass the limit.
async function countLookup(db: Database, viewer: Viewer, now: Date): Promise<boolean> {
  const hourOn = sql`${users.companyLookupsSince} > ${new Date(now.getTime() - HOUR_MS)}`;
  const counted = await db
    .update(users)
    .set({
      companyLookups: sql`case when ${hourOn} then ${users.companyLookups} + 1 else 1 end`,
      companyLookupsSince: sql`case when ${hourOn} then ${users.companyLookupsSince} else ${now} end`,
    })
    .where(
      and(
        eq(users.id, viewer.userId),
        sql`not (coalesce(${hourOn}, false) and ${users.companyLookups} >= ${LOOKUPS_PER_HOUR})`,
      ),
    )
    .returning({ id: users.id });
  return counted.length > 0;
}

// Capital letters don't make it a different board.
const isBoard = ({ provider, board }: { provider: BoardProvider; board: string }) =>
  and(
    eq(watchedCompanies.provider, provider),
    sql`lower(${watchedCompanies.board}) = ${board.toLowerCase()}`,
  );

// Finds the board a link is to, or the boards a company by this name seems to have. Only a guess
// for a name, so the User confirms it. unreachable says a site couldn't be asked, even when another
// found the company.
export async function findCompanyBoards(
  { db, clock, fetcher }: AddCompanyDeps,
  viewer: Viewer,
  query: string,
): Promise<({ ok: true; unreachable: boolean } & FindCompanyResponse) | Refused> {
  const refusal = await whyRefused(db, viewer, clock.now());
  if (refusal) return { ok: false, refusal };
  if (!fetcher) return { ok: false, refusal: "unavailable" };
  if (!(await countLookup(db, viewer, clock.now()))) return { ok: false, refusal: "too_many_lookups" };
  const client = createImpatientClient({ fetcher, clock }, TIMEOUT_MS);

  const url = linkIn(query);
  const linked = url && boardInLink(url);
  if (url && !linked) return { ok: true, boards: [], problem: "unsupported", unreachable: false };

  let unreachable = false;
  const look = async (provider: BoardProvider, board: string): Promise<FoundBoard | null> => {
    try {
      const fetched = await JOB_SOURCES[provider].fetchBoard(client, board, null);
      const listings = fetched === "not_modified" ? [] : usOrRemote(fetched.listings);
      // A guess at a name that finds an empty board has found nothing.
      if (!linked && listings.length === 0) return null;
      const [existing] = await db.select().from(watchedCompanies).where(isBoard({ provider, board }));
      return {
        provider,
        board,
        companyName: await nameFor(client, existing, { provider, board }, linked ? null : query),
        jobListings: listings.length,
        sampleTitles: listings.slice(0, SAMPLES).map((l) => l.title),
        alreadyWatched: existing?.status === "active",
      };
    } catch (err) {
      if (!(err instanceof JobSourceError)) throw err;
      if (err.reason !== "not_found") unreachable = true;
      return null;
    }
  };

  const found = linked
    ? [await look(linked.provider, linked.board)]
    : await Promise.all(
        boardProviders.flatMap((provider) => boardsNamed(query).map((board) => look(provider, board))),
      );
  const boards = found.filter((b) => b !== null);
  const problem = boards.length > 0 ? null : unreachable ? "unreachable" : "not_found";
  return { ok: true, boards, problem, unreachable };
}

// What a board's company is called, everywhere: the name it has already, Greenhouse's name for it,
// the name the User searched for when that's what found the board, or else the board's own. So the
// request to add one can't name it anything else: every User sees that name.
async function nameFor(
  client: SourceClient,
  existing: { companyName: string } | undefined,
  { provider, board }: { provider: BoardProvider; board: string },
  searchedFor: string | null,
): Promise<string> {
  const official = existing ? null : provider === "greenhouse" ? await nameOf(client, board) : null;
  const searched = searchedFor?.trim();
  const named = searched && boardsNamed(searched).includes(board.toLowerCase()) ? searched : null;
  return (existing?.companyName ?? official ?? named ?? titleCased(board)).slice(0, COMPANY_LIMITS.name);
}

const nameOf = (client: SourceClient, board: string) =>
  greenhouseCompanyName(client, board).catch((err: unknown) => {
    if (err instanceof JobSourceError) return null;
    throw err;
  });

// Adds a Watched Company, or brings back an inactive one, and fetches it. One that's already watched
// is left alone, and doesn't count toward the User's limit.
export async function addWatchedCompany(
  { db, clock, fetcher }: AddCompanyDeps,
  viewer: Viewer,
  asked: AddCompanyRequest,
): Promise<{ ok: true; companyName: string; jobListings: number } | Refused> {
  if (viewer.kind === "demo") return { ok: false, refusal: "not_in_demo" };
  const now = clock.now();
  const [existing] = await db.select().from(watchedCompanies).where(isBoard(asked));
  if (existing?.status === "active") return { ok: true, companyName: existing.companyName, jobListings: 0 };
  const refusal = await whyRefused(db, viewer, now);
  if (refusal) return { ok: false, refusal };
  if (!fetcher) return { ok: false, refusal: "unavailable" };

  let fetched: BoardFetch;
  let companyName: string;
  try {
    const client = createImpatientClient({ fetcher, clock }, TIMEOUT_MS);
    fetched = await JOB_SOURCES[asked.provider].fetchBoard(client, existing?.board ?? asked.board, null);
    // The name the confirm step showed: the request's own counts only as the name searched for.
    companyName = await nameFor(client, existing, asked, asked.companyName);
  } catch (err) {
    if (err instanceof JobSourceError) return { ok: false, refusal: "unavailable" };
    throw err;
  }

  const added = await db.transaction(async (tx) => {
    // One at a time, so that two at once can't pass a limit or add a board twice.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('add a Watched Company'))`);
    const [current] = await tx.select().from(watchedCompanies).where(isBoard(asked));
    if (current?.status === "active") return current;
    const refusal = await whyRefused(tx, viewer, now);
    if (refusal) return refusal;
    const adding = { status: "active" as const, addedByUserId: viewer.userId, addedAt: now };
    const [row] = current
      ? await tx
          .update(watchedCompanies)
          .set({ ...adding, notFoundSince: null })
          .where(eq(watchedCompanies.id, current.id))
          .returning()
      : await tx
          .insert(watchedCompanies)
          .values({ provider: asked.provider, board: asked.board, companyName, ...adding, createdAt: now })
          .returning();
    return row!;
  });
  if (typeof added === "string") return { ok: false, refusal: added };
  const { found } = await saveBoard(db, added.id, fetched, now);
  return { ok: true, companyName: added.companyName, jobListings: found };
}

// The owner's tools (npm run accounts) -----------------------------------------

export function listAddedCompanies(db: Database) {
  return db
    .select({
      provider: watchedCompanies.provider,
      board: watchedCompanies.board,
      companyName: watchedCompanies.companyName,
      addedBy: users.email,
    })
    .from(watchedCompanies)
    .leftJoin(users, eq(users.id, watchedCompanies.addedByUserId))
    .where(and(eq(watchedCompanies.status, "active"), isNotNull(watchedCompanies.addedAt)))
    .orderBy(asc(watchedCompanies.addedAt));
}

// Stops watching "<provider>/<board>". Returns how many Job Listings that closed, or null when
// there's no such company.
export function removeWatchedCompany(db: Database, which: string, now: Date): Promise<number | null> {
  return db.transaction(async (tx) => {
    await takeTurnsSaving(tx);
    const [providerName, board = ""] = which.split("/");
    const provider = boardProviders.find((p) => p === providerName);
    if (!provider) return null;
    const [company] = await tx.select().from(watchedCompanies).where(isBoard({ provider, board }));
    return company ? stopWatching(tx, company, now) : null;
  });
}

// Names and links ---------------------------------------------------------------

// "jobs.lever.co/acme", with or without the https; not "Acme Robotics".
function linkIn(query: string): URL | null {
  const text = query.trim();
  if (!/^https?:\/\//i.test(text) && !/^[\w-]+(\.[\w-]+)+([/?#]\S*)?$/.test(text)) return null;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

const LINK_HOSTS: Record<string, BoardProvider> = {
  "boards.greenhouse.io": "greenhouse",
  "job-boards.greenhouse.io": "greenhouse",
  "jobs.lever.co": "lever",
  "jobs.ashbyhq.com": "ashby",
};

function boardInLink({ hostname, pathname, searchParams }: URL) {
  const provider = LINK_HOSTS[hostname.replace(/^www\./, "")];
  const [first] = pathname.split("/").filter(Boolean);
  // Greenhouse's job board inside a company's own site: /embed/job_board?for=acme.
  const board = provider === "greenhouse" && first === "embed" ? searchParams.get("for") : first;
  return provider && board && /^[\w.-]{1,100}$/.test(board) ? { provider, board } : null;
}

// What a company by this name would likely call its board: "Acme Robotics, Inc." → acmerobotics,
// acme-robotics.
function boardsNamed(name: string): string[] {
  const plain = name.normalize("NFD").replace(/\p{M}/gu, "").replace(/&/g, " and ").replace(/['’]/g, "");
  const words = plain.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  if (words.length > 1 && /^(inc|llc|ltd|corp|co)$/.test(words.at(-1)!)) words.pop();
  return [...new Set([words.join(""), words.join("-")])].filter((b) => b !== "" && b.length <= 100);
}

// "acme-robotics" → "Acme Robotics".
const titleCased = (board: string) =>
  board
    .split(/[-_.]+/)
    .filter(Boolean)
    .map((word) => word[0]!.toUpperCase() + word.slice(1))
    .join(" ");
