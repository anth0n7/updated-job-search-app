import { and, asc, eq, inArray, isNull, notExists, sql, type SQL } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import { remoteProviders, type Provider } from "@ardua/shared";
import { normalizedCompanyName } from "../company-name.ts";
import type { Tx } from "../db/client.ts";
import { jobListings, jobListingSources } from "../db/schema.ts";
import { compatibleLocations } from "../locations/compatible-locations.ts";
import type { SourceListing } from "./job-source.ts";

// The same job found on several Job Sources is one Job Listing. Whether it's the same is decided
// once, when a Job Source first lists it; Job Listings the app already has are never combined.

// Of these new finds, those that are the same job as an open Job Listing found
// elsewhere, with that Job Listing's id. `here` is the Job Source they were found on: two listings on
// one board are two jobs, however alike, so a Job Listing is never matched to its own board's finds,
// and is matched to one at most.
type Find = SourceListing & { companyName: string };
export async function findDuplicates(
  tx: Tx,
  here: { provider: Provider; board: string },
  finds: Find[],
): Promise<Map<Find, string>> {
  if (finds.length === 0) return new Map();
  const foundHere = tx
    .select({ id: jobListingSources.id })
    .from(jobListingSources)
    .where(
      and(
        eq(jobListingSources.jobListingId, jobListings.id),
        eq(jobListingSources.provider, here.provider),
        eq(jobListingSources.board, here.board),
      ),
    );
  // Compared as Postgres keeps every Job Listing's, so it does this too.
  const named = sql<string>`given.name`;
  const names = [...new Set(finds.map((find) => find.companyName))];
  const companies = new Map(
    (
      await tx
        .select({ name: named, normalized: normalizedCompanyName(named) })
        .from(sql`unnest(${sql.param(names)}::text[]) as given(name)`)
    ).map(({ name, normalized }) => [name, normalized]),
  );
  const candidates = await tx
    .select({
      id: jobListings.id,
      company: jobListings.normalizedCompanyName,
      title: jobListings.title,
      places: jobListings.places,
      workMode: jobListings.workMode,
    })
    .from(jobListings)
    .where(
      and(
        eq(jobListings.kind, "fetched"),
        isNull(jobListings.closedAt),
        inArray(jobListings.normalizedCompanyName, [...companies.values()]),
        notExists(foundHere),
      ),
    )
    .orderBy(asc(jobListings.createdAt), asc(jobListings.id));

  const duplicates = new Map<Find, string>();
  for (const { id, company, title, places, workMode } of candidates) {
    const same = finds.find(
      (find) =>
        !duplicates.has(find) &&
        companies.get(find.companyName) === company &&
        normalizedTitle(find.title) === normalizedTitle(title) &&
        compatibleLocations(find.location, { places: places ?? [], workMode }),
    );
    if (same) duplicates.set(same, id);
  }
  return duplicates;
}

// A job title as titles are compared: capitals and punctuation ignored, except that "C", "C++" and
// "C#" stay different.
function normalizedTitle(title: string): string {
  const words = title.normalize("NFKC").toLowerCase().replace(/['’]/g, "");
  return words.replace(/[^\p{L}\p{M}\p{N}+#]+/gu, " ").trim();
}

// Which of a Job Listing's sources speaks for it: the Watched Company's own Job Listing before a copy
// of it on Remotive or RemoteOK, then the one that found it first. Sort by these, first wins.
export function sourceRank(source: typeof jobListingSources = jobListingSources): SQL[] {
  return [
    sql`(${inArray(source.provider, [...remoteProviders])})`,
    sql`${source.firstSeenAt}`,
    sql`${source.id}`,
  ];
}

// True of a source no open source of another Job Source outranks. Only its edits are saved, so two
// copies that word a job differently don't keep overwriting each other.
export function speaksForListing(tx: Tx): SQL<boolean> {
  const other = alias(jobListingSources, "other_source");
  const row = (rank: SQL[]) => sql`(${sql.join(rank, sql`, `)})`;
  const outranking = tx
    .select({ id: other.id })
    .from(other)
    .where(
      and(
        eq(other.jobListingId, jobListingSources.jobListingId),
        isNull(other.closedAt),
        sql`(${other.provider}, ${other.board}) <> (${jobListingSources.provider}, ${jobListingSources.board})`,
        sql`${row(sourceRank(other as unknown as typeof jobListingSources))} < ${row(sourceRank())}`,
      ),
    );
  return sql<boolean>`${notExists(outranking)}`;
}
