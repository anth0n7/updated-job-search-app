import type { SearchCriteria } from "@ardua/shared";
import { and, gte, inArray, or, sql, type SQL } from "drizzle-orm";
import { stateNames } from "./us-states.ts";
import type { Database, Tx } from "./db/client.ts";
import { codeIn } from "./log.ts";
import type { Viewer } from "./viewer.ts";
import { saysWords, type ViewerJobListings } from "./viewer-job-listings.ts";

// What a search finds. One rule for the search bar, Saved Searches, and everything else that
// asks whether a Job Listing fits one.

// The condition for a Job Listing to fit the criteria, for a query over viewerJobListings.
// Every criterion given must hold.
export function fitsSearch(
  listings: ViewerJobListings,
  viewer: Viewer,
  criteria: SearchCriteria,
  now: Date,
): SQL {
  const { keywords, places, workModes, postedWithinDays } = criteria;
  return (
    and(
      postedWithinDays === null
        ? undefined
        : gte(listings.postedAt, new Date(now.getTime() - postedWithinDays * 24 * 60 * 60 * 1000)),
      fitsWorkModes(listings, workModes),
      fitsPlaces(listings, places),
      // Last, as it can read whole descriptions.
      fitsKeywords(listings, viewer, keywords),
    ) ?? sql`true`
  );
}

// The longest one query of a search may take. A search the index of words can't answer reads every
// description, and with many words that takes many seconds: it's refused instead of keeping the
// database busy for everyone.
export const SEARCH_TIMEOUT_MS = 3000;
const QUERY_CANCELED = "57014";

export class SearchTooBroadError extends Error {
  constructor() {
    super("The search took too long");
    this.name = "SearchTooBroadError";
  }
}

// Runs a search's queries, each allowed SEARCH_TIMEOUT_MS. Throws SearchTooBroadError past that.
export async function withSearchTimeout<T>(db: Database, search: (tx: Tx) => Promise<T>): Promise<T> {
  return (await searchOrTooBroad(db, search)) ?? Promise.reject(new SearchTooBroadError());
}

// Null when the search takes too long.
async function searchOrTooBroad<T>(db: Database, search: (tx: Tx) => Promise<T>): Promise<T | null> {
  try {
    return await db.transaction(async (tx) => {
      await tx.execute(sql.raw(`set local statement_timeout = ${SEARCH_TIMEOUT_MS}`));
      return search(tx);
    });
  } catch (err) {
    if (codeIn(err) === QUERY_CANCELED) return null;
    throw err;
  }
}

// What searchInParts found: all the parts searched together, or, when that took too long, each
// part searched on its own, null for a part too broad to search even then.
export type FoundInParts<R> = { together: R } | { each: (R | null)[] };

// Searches several parts (Saved Searches, say) in one go, allowed SEARCH_TIMEOUT_MS. When that takes
// too long, searches each part on its own, one at a time, so that one too broad doesn't keep the
// others from being searched, and the slow ones don't keep the database busy together.
//
// firstIsQuick: the first part is quick to search, so if it alone takes too long, it isn't a part
// that's slow but the database: trying the rest would only wait longer, so it throws instead.
export async function searchInParts<P, R>(
  db: Database,
  parts: P[],
  search: (tx: Tx, parts: P[]) => Promise<R>,
  { firstIsQuick = false }: { firstIsQuick?: boolean } = {},
): Promise<FoundInParts<R>> {
  const together = await searchOrTooBroad(db, (tx) => search(tx, parts));
  if (together !== null) return { together };
  // It was searched on its own just now.
  if (parts.length === 1 && !firstIsQuick) return { each: [null] };
  const each: (R | null)[] = [];
  for (const part of parts) {
    const found = await searchOrTooBroad(db, (tx) => search(tx, [part]));
    if (found === null && firstIsQuick && each.length === 0) {
      throw new Error("The database took too long to search");
    }
    each.push(found);
  }
  return { each };
}

// Keywords ---------------------------------------------------------------------

// The longest word a search looks for. Nothing longer is a word anyone writes, and the index can't be
// asked for it.
const LONGEST_WORD = 100;

// The phrases a search's keywords name, each a list of words: commas mean "or". A word over
// LONGEST_WORD characters is left out.
export function keywordPhrases(keywords: string): string[][] {
  return keywords
    .split(",")
    .map((phrase) =>
      phrase.split(/\s+/).filter((word) => /[\p{L}\p{N}]/u.test(word) && word.length <= LONGEST_WORD),
    )
    .filter((words) => words.length > 0);
}

// A phrase fits when the Job Listing says it outright, or has all of its words with at least one
// in the title or company: a description alone can hold any few words far apart.
//
// Reading every description takes seconds, so the index of words (saysWords) is asked first, and only
// the Job Listings it finds are read, if any need to be.
function fitsKeywords(listings: ViewerJobListings, viewer: Viewer, keywords: string): SQL | undefined {
  if (keywords.trim() === "") return undefined;
  const phrases = keywordPhrases(keywords);
  // Only punctuation: nothing says that.
  if (phrases.length === 0) return sql`false`;

  const queries = phrases.map(allWordsQuery);
  if (queries.some((query) => query === null)) {
    return or(...phrases.map((words) => reads(listings, words, false)));
  }
  const found = saysWords(listings, viewer, queries.map((query) => `(${query})`).join(" | "));
  if (phrases.every(([word, ...rest]) => isPlain(word!) && rest.length === 0)) return found;

  const fits = phrases.map((words, i) => {
    if (phrases.length === 1) return reads(listings, words, true);
    const foundThis = saysWords(listings, viewer, queries[i]!);
    return sql`case when ${foundThis} then ${reads(listings, words, true)} else false end`;
  });
  // In a case, so Postgres can't read the descriptions first.
  return sql`case when ${found} then ${or(...fits)} else false end`;
}

// The condition for a Job Listing to fit a phrase, read from its text. `isFound` says the index has
// found it: then the plain words needn't be read for again.
function reads(listings: ViewerJobListings, words: string[], isFound: boolean): SQL {
  const heading = sql`concat_ws(' | ', ${listings.title}, ${listings.companyName})`;
  const everything = sql`concat_ws(' | ', ${listings.title}, ${listings.companyName}, ${listings.description})`;
  const patterns = words.map(wordPattern);
  const saysOutright = sql`${everything} ~* ${bounded(patterns.join("[^[:alnum:]]+"))}`;
  if (patterns.length === 1) return saysOutright;
  const unsure = patterns.filter((_, i) => !isFound || !isPlain(words[i]!));
  return or(
    // The title first: it's quick, and usually settles it.
    and(
      or(...patterns.map((p) => sql`${heading} ~* ${bounded(p)}`)),
      ...unsure.map((p) => sql`${everything} ~* ${bounded(p)}`),
    ),
    saysOutright,
  )!;
}

// A word as the index has it (migration 0019): letters in any alphabet and digits, with any + or #
// after them. Postgres's [[:alnum:]] also takes accented and non-English letters, given the
// database's UTF-8 locale (en_US.UTF-8 locally and in CI, C.UTF-8 on Neon).
const INDEXED_WORD = /[\p{L}\p{Nd}]+[+#]*/gu;

// A word that's one word in the index too, so that finding it there is enough.
const isPlain = (word: string) => new RegExp(`^${INDEXED_WORD.source}$`, "u").test(trimmedWord(word));

// The tsquery every Job Listing with all these words fits; so may some others. Null when they can't
// be looked up. The database puts it in lower case, as the index does.
function allWordsQuery(words: string[]): string | null {
  const known = words.map(wordQuery).filter((query) => query !== null);
  return known.length > 0 ? known.join(" & ") : null;
}

// Past this many hyphens, the parts of a word are looked up as separate words: every way of writing
// it would make a query too long.
const MOST_HYPHENS = 3;

function wordQuery(word: string): string | null {
  const parts = trimmedWord(word.normalize("NFC")).split("-").filter(Boolean);
  // A letter with a separate accent mark may be split up by the index some other way.
  if (parts.some((part) => /\p{M}/u.test(part))) return null;
  // Each hyphen could be there or not, so "full-stack" is "full" and "stack", or "fullstack".
  const spellings =
    parts.length > MOST_HYPHENS + 1
      ? [parts.join(" ")]
      : parts.reduce<string[]>(
          (before, part) =>
            before.length === 0 ? [part] : before.flatMap((b) => [`${b} ${part}`, b + part]),
          [],
        );
  const queries = spellings.map((spelling) => {
    const found = spelling.match(INDEXED_WORD) ?? [];
    if (found.length === 0) return null;
    const endsInWord = /[\p{L}\p{Nd}+#]$/u.test(spelling);
    return found
      .map((w, i) =>
        endsInWord && i === found.length - 1 && /[\p{L}\p{Nd}]$/u.test(w)
          ? `('${w}' | '${w}s' | '${w}es')`
          : `'${w}'`,
      )
      .join(" & ");
  });
  if (queries.some((query) => query === null)) return null;
  return `(${queries.map((query) => `(${query})`).join(" | ")})`;
}

// Words that say a job's level or nothing, not what the job is.
const NOT_THE_JOB =
  /^(junior|jr|senior|sr|principal|entry|entry-level|mid|mid-level|level|i|ii|iii|iv|of|the|and|for|an?|to)\.?$/i;
// Words that titles use for the same thing.
const SAME_WORDS = [["developer", "engineer", "programmer"]];
const HYPHENATED: Record<string, string> = {
  frontend: "front-end",
  backend: "back-end",
  fullstack: "full-stack",
};

// Whether a Job Listing's title is close to one a User is looking for: it has every word of it, or all
// but one of three or more. Its level doesn't matter: the Profile filters see to that.
export function titleIsCloseTo(listings: ViewerJobListings, targetTitle: string): SQL {
  const words = targetTitle.split(/[\s,/&()–—]+/).filter((word) => /[\p{L}\p{N}]/u.test(word));
  const telling = words.filter((word) => !NOT_THE_JOB.test(word));
  const named = telling.length > 0 ? telling : words;
  if (named.length === 0) return sql`false`;
  const says = named.map((word) => {
    const same = SAME_WORDS.find((group) => group.includes(word.toLowerCase())) ?? [word];
    const patterns = same.map((w) => wordPattern(HYPHENATED[w.toLowerCase()] ?? w));
    return sql`(coalesce(${listings.title} ~* ${bounded(patterns.join("|"))}, false))::int`;
  });
  const needed = named.length > 2 ? named.length - 1 : named.length;
  return sql`(${sql.join(says, sql` + `)}) >= ${needed}`;
}

const escapeRegex = (text: string) => text.replace(/[^\p{L}\p{N}\s]/gu, "\\$&");

// A whole word or phrase. "c" isn't in "c++".
const bounded = (pattern: string) => `(^|[^[:alnum:]])(${pattern})($|[^[:alnum:]+#])`;

// A word without the quotes around it, or a plural's s.
function trimmedWord(word: string): string {
  const trimmed = word.replace(/^["'“”()]+|["'“”()]+$/g, "");
  return /[^s]s$/i.test(trimmed) && trimmed.length > 3 ? trimmed.slice(0, -1) : trimmed;
}

// One word, singular or plural, with a hyphen as a hyphen, a space, or nothing:
// "full-stack" finds "full stack" and "fullstack".
function wordPattern(word: string): string {
  const parts = trimmedWord(word).split("-").filter(Boolean).map(escapeRegex);
  return `${parts.join("[-[:space:]]?")}(s|es)?`;
}

// Work modes -------------------------------------------------------------------

// Says it's remote, in its work mode or its location text.
const isRemote = (listings: ViewerJobListings) =>
  sql`(coalesce(${listings.workMode} = 'remote', false) or coalesce(${listings.locationText} ~* '\\yremote\\y', false))`;

// A Job Listing that states no work mode could be hybrid or on-site, unless its location says remote.
function fitsWorkModes(listings: ViewerJobListings, modes: SearchCriteria["workModes"]): SQL | undefined {
  if (modes.length === 0) return undefined;
  const unstated = sql`${listings.workMode} is null`;
  const remote = isRemote(listings);
  return or(
    inArray(listings.workMode, modes),
    modes.includes("remote") ? and(unstated, remote) : undefined,
    modes.some((mode) => mode !== "remote") ? and(unstated, sql`not ${remote}`) : undefined,
  );
}

// Places -----------------------------------------------------------------------

function fitsPlaces(listings: ViewerJobListings, places: string[]): SQL | undefined {
  const conditions = places.map((place) => fitsPlace(listings, place));
  // Any one place is enough, so one that allows anywhere allows everything.
  if (conditions.includes(undefined)) return undefined;
  return or(...conditions);
}

const COUNTRY = "(us|usa|u\\.s\\.a?\\.?|united states)";

// Undefined when the place is anywhere: every Job Listing kept is in the US or remote.
function fitsPlace(listings: ViewerJobListings, place: string): SQL | undefined {
  const read = readPlace(place);
  if (read === "remote") return isRemote(listings);
  if (read === "anywhere") return undefined;
  const { named, city, state } = read;
  const location = listings.locationText;
  const asTyped = sql`${location} ~* ${bounded(spaced(named))}`;
  if (!state) return asTyped;
  const name = stateNames[state];
  if (!city) {
    // Virginia isn't West Virginia, and Washington isn't Washington, DC.
    const notAnother = `(?<!west )${spaced(name)}(?!,?\\s*d\\.?c)`;
    // Two capital letters: "or" and "in" are words.
    return sql`(${location} ~* ${bounded(notAnother)} or ${location} ~ ${bounded(state)})`;
  }
  // The city, then its state; or the city with no state after it, which could be this one.
  const itsState = `[,\\s]+(${state}|${spaced(name)})($|[^[:alnum:]])`;
  const noState = `(,?\\s*${COUNTRY})?\\s*($|[;|/•()–-]|\\s(or|and)\\s)`;
  return sql`(${asTyped} or ${location} ~* ${`(^|[^[:alnum:]])${spaced(city)}(${itsState}|${noState})`})`;
}

// What a place someone typed means: remote, anywhere in the US, or somewhere by name.
export function readPlace(place: string) {
  if (/\bremote\b/i.test(place)) return "remote" as const;
  const named = place
    .split(",")
    .map((part) => part.trim())
    .filter((part) => part && !new RegExp(`^${COUNTRY}$`, "i").test(part))
    .join(" ");
  if (named === "" || /^anywhere$/i.test(named)) return "anywhere" as const;
  return { named, ...cityAndState(named) };
}

const spaced = (text: string) =>
  text
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean)
    .join("[^[:alnum:]]+");

// "Columbus OH" and "columbus ohio" name a city and its state; "Ohio" a state; "Bay Area" neither.
function cityAndState(named: string): { city: string | null; state: keyof typeof stateNames | null } {
  const states = Object.entries(stateNames) as [keyof typeof stateNames, string][];
  const lower = named.toLowerCase();
  const alone = states.find(([code, name]) => code === named || name.toLowerCase() === lower);
  if (alone) return { city: null, state: alone[0] };
  // Longest name first, so "Charleston West Virginia" isn't a Charleston West in Virginia.
  const byLength = [...states].sort(([, a], [, b]) => b.length - a.length);
  for (const [code, name] of byLength) {
    for (const ending of [` ${name.toLowerCase()}`, ` ${code.toLowerCase()}`]) {
      if (lower.endsWith(ending)) return { city: named.slice(0, -ending.length), state: code };
    }
  }
  return { city: null, state: null };
}
