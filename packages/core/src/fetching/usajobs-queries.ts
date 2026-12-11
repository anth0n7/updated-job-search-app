import { searchCriteria, type SearchCriteria } from "@ardua/shared";
import { and, eq, notInArray } from "drizzle-orm";
import type { Database, Tx } from "../db/client.ts";
import { savedSearches, usaJobsQueries, users } from "../db/schema.ts";
import { keywordPhrases, readPlace } from "../search.ts";
import { stateNames } from "../us-states.ts";

// The queries Users' Saved Searches ask of USAJobs, and whose turn it is.

export interface UsaJobsQuery {
  // The same for identical queries.
  key: string;
  title: string | null;
  // Any one of these.
  locations: string[];
  remote: boolean;
}

// Saved Searches' titles and locations as queries: one for each phrase, since USAJobs looks for one
// title at a time. A search with neither would ask for every federal Job Listing, so it asks none.
export function queriesFor({ keywords, places, workModes }: SearchCriteria): UsaJobsQuery[] {
  const phrases = keywordPhrases(keywords).map((words) => words.join(" "));
  // Only punctuation finds nothing.
  if (keywords.trim() !== "" && phrases.length === 0) return [];
  const titles = phrases.length > 0 ? phrases : [null];

  const read = places.map(readPlace);
  const onlyRemote = workModes.length === 1 && workModes[0] === "remote";
  const named = read.flatMap((p) => (typeof p === "string" ? [] : [usaJobsName(p)]));
  const wheres: Pick<UsaJobsQuery, "locations" | "remote">[] = [];
  if (read.length === 0 || read.includes("anywhere")) wheres.push({ locations: [], remote: onlyRemote });
  else {
    if (read.includes("remote")) wheres.push({ locations: [], remote: true });
    if (named.length > 0) wheres.push({ locations: named, remote: onlyRemote });
  }

  return titles.flatMap((title) =>
    wheres
      .filter((where) => title || where.locations.length > 0 || where.remote)
      .map((where) => ({ title, ...where, key: keyOf(title, where) })),
  );
}

// As USAJobs names places: "Atlanta, Georgia". Semicolons would make it several.
function usaJobsName({ named, city, state }: Exclude<ReturnType<typeof readPlace>, string>): string {
  if (state === "DC") return "Washington DC, District of Columbia";
  const name = state ? [city, stateNames[state]].filter(Boolean).join(", ") : named;
  return name.replace(/[;\s]+/g, " ").trim();
}

const keyOf = (title: string | null, { locations, remote }: Pick<UsaJobsQuery, "locations" | "remote">) =>
  JSON.stringify([
    title?.toLowerCase() ?? null,
    [...new Set(locations.map((l) => l.toLowerCase()))].sort(),
    remote,
  ]);

// Every query of every User's Saved Searches, once each, longest-waiting first. Never a Demo
// Account's. Forgets queries no Saved Search asks any more.
export async function queriesWaiting(db: Database): Promise<UsaJobsQuery[]> {
  const rows = await db
    .select({ search: savedSearches })
    .from(savedSearches)
    .innerJoin(users, eq(users.id, savedSearches.userId))
    .where(and(eq(users.kind, "real"), eq(users.disabled, false)));
  // A new query has waited since its Saved Search was made.
  const waiting = new Map<string, { query: UsaJobsQuery; since: number }>();
  for (const { search } of rows) {
    const since = search.createdAt.getTime();
    for (const query of queriesFor(searchCriteria.parse(search))) {
      const before = waiting.get(query.key);
      if (!before || since < before.since) waiting.set(query.key, { query, since });
    }
  }
  await db.delete(usaJobsQueries).where(notInArray(usaJobsQueries.key, [...waiting.keys()]));
  for (const { key, lastAskedAt } of await db.select().from(usaJobsQueries)) {
    waiting.get(key)!.since = lastAskedAt.getTime();
  }
  return [...waiting.values()]
    .sort((a, b) => a.since - b.since || a.query.key.localeCompare(b.query.key))
    .map(({ query }) => query);
}

// A query has had its turn, whether or not it worked; `newestOnly` says how it went when it did.
export async function recordAsked(
  db: Database,
  { key }: UsaJobsQuery,
  now: Date,
  newestOnly?: boolean,
): Promise<void> {
  await db
    .insert(usaJobsQueries)
    .values({ key, lastAskedAt: now, newestOnly: newestOnly ?? false })
    .onConflictDoUpdate({ target: usaJobsQueries.key, set: { lastAskedAt: now, newestOnly } });
}

// For each search, whether USAJobs had more for it than the newest ones the app fetched.
export async function showNewestOnly(db: Database | Tx, searches: SearchCriteria[]): Promise<boolean[]> {
  const rows = await db
    .select({ key: usaJobsQueries.key })
    .from(usaJobsQueries)
    .where(eq(usaJobsQueries.newestOnly, true));
  const keys = new Set(rows.map((row) => row.key));
  return searches.map((search) => queriesFor(search).some((query) => keys.has(query.key)));
}
