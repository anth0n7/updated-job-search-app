// The demo's real Job Listings: fetched once from real company boards and scored once with Haiku
// against the sample User, then saved in the repo (real-job-listings.json) for every Demo Account to
// share. Run by `npm run demo:snapshot`, on a throwaway database.
import { hasFullDescription, matchLabels, type Checklist, type MatchLabel } from "@ardua/shared";
import { and, desc, eq, gt } from "drizzle-orm";
import { createAiGateway, type AnthropicClients } from "../ai-gateway.ts";
import type { Clock } from "../clock.ts";
import type { Database } from "../db/client.ts";
import { matches, watchedCompanies } from "../db/schema.ts";
import { seedSampleProfile } from "../demo-accounts.ts";
import { fetchCompany } from "../fetching/fetch-company.ts";
import { createSourceClient, type HttpFetcher } from "../fetching/source-client.ts";
import type { Logger } from "../log.ts";
import { scoreJobListing } from "../match-scorer.ts";
import { createUserWithSession } from "../testing/accounts.ts";
import type { Viewer } from "../viewer.ts";
import { viewerJobListings } from "../viewer-job-listings.ts";

export interface RealSampleListing {
  // Fixed, so the shared set is updated in place rather than duplicated.
  id: string;
  title: string;
  companyName: string;
  // For the Logo.dev logo.
  companyDomain: string | null;
  locationText: string | null;
  workMode: "remote" | "hybrid" | "on_site" | null;
  salaryText: string | null;
  description: string;
  // How long before the snapshot it was posted.
  postedHoursAgo: number;
  // Its label is worked out when it's saved, as every Match's is.
  match: {
    isLoose: boolean;
    scoredBeforeProfileChange: boolean;
    checklist: Checklist;
  };
}

export interface SnapshotCompany {
  provider: (typeof watchedCompanies.$inferInsert)["provider"];
  board: string;
  companyName: string;
  companyDomain: string;
}

// Titles a junior developer might apply for, those that say they're for one, and fields the sample
// User isn't in or levels they aren't at.
const DEVELOPER =
  /\b(software|developer|front[- ]?end|back[- ]?end|full[- ]?stack|web|product engineer|support engineer)\b/i;
const JUNIOR = /\b(junior|jr\.?|entry|associate|new grad|graduate|early career|apprentice|i|l1|l2)\b/i;
const NOT_FOR_THEM =
  /\b(senior|sr\.?|staff|principal|lead|manager|director|head|vp|architect|chief|ii|iii|iv|intern|internship|sales|recruit\w*|talent|counsel|legal|security|reliability|sre|machine learning|ml|ai|data|infrastructure|systems|hardware|electrical|mechanical|firmware|network)\b/i;
// Only Job Listings posted this recently.
const POSTED_WITHIN_MS = 30 * 24 * 60 * 60 * 1000;
// No more than this many from one company, so the feed shows many logos.
const PER_COMPANY = 2;
const HOUR_MS = 60 * 60 * 1000;

// Fetches the given companies' boards, scores twice `count` of the Job Listings a junior developer might
// apply for (junior titles first, then the newest), and keeps the `count` best Matches. The database
// must be a throwaway one.
export async function takeDemoSnapshot(deps: {
  db: Database;
  clients: AnthropicClients;
  clock: Clock;
  fetcher: HttpFetcher;
  wait: (ms: number) => Promise<void>;
  logger: Logger;
  print: (line: string) => void;
  companies: SnapshotCompany[];
  count: number;
}): Promise<RealSampleListing[]> {
  const { db, clock, print } = deps;
  const now = clock.now();

  const client = createSourceClient(deps);
  const watched = await db.insert(watchedCompanies).values(deps.companies).returning();
  for (const company of watched) {
    const fetched = await fetchCompany({ db, clock, client }, company);
    print(
      `${company.companyName}: ${fetched.outcome}, ${fetched.found} found${fetched.error ? ` (${fetched.error})` : ""}`,
    );
  }

  const { userId } = await createUserWithSession(db, clock, { name: "Sample User", kind: "real" });
  await db.transaction((tx) => seedSampleProfile(tx, userId, now));
  const viewer: Viewer = { userId, name: "Sample User", kind: "real", expiresAt: null, createdAt: now };
  const ai = createAiGateway({ db, clock, clients: deps.clients, logger: deps.logger });

  const scored: { label: MatchLabel; listing: Omit<RealSampleListing, "id"> }[] = [];
  for (const l of await candidates(db, viewer, now)) {
    if (scored.length === deps.count * 2) break;
    await scoreJobListing({ db, ai, clock }, viewer, l.id, "demo-snapshot");
    const [match] = await db
      .select()
      .from(matches)
      .where(and(eq(matches.userId, userId), eq(matches.jobListingId, l.id)));
    if (!match) {
      print(`Skipped, not scored: ${l.title} (${l.companyName})`);
      continue;
    }
    print(`${match.label}: ${l.title} (${l.companyName})`);
    scored.push({
      label: match.label,
      listing: {
        title: l.title,
        companyName: l.companyName,
        companyDomain: l.companyDomain,
        locationText: l.locationText,
        workMode: l.workMode,
        salaryText: l.salaryText,
        description: l.description!,
        postedHoursAgo: Math.round((now.getTime() - l.postedAt.getTime()) / HOUR_MS),
        match: {
          isLoose: match.isLoose,
          scoredBeforeProfileChange: match.scoredBeforeProfileChange,
          checklist: match.checklist,
        },
      },
    });
  }
  const rank = (s: (typeof scored)[number]) => matchLabels.indexOf(s.label);
  const kept = scored
    .map((s, i) => ({ s, i }))
    .sort((a, b) => rank(a.s) - rank(b.s) || a.i - b.i)
    .slice(0, deps.count)
    .map(({ s }, i) => ({ id: `5a3b1e00-0000-4000-9000-${String(i + 1).padStart(12, "0")}`, ...s.listing }));
  return kept;
}

// Open fetched Job Listings worth scoring for the sample User, in the order to score them.
async function candidates(db: Database, viewer: Viewer, now: Date) {
  const listings = viewerJobListings(db, viewer);
  const rows = await db
    .select()
    .from(listings)
    .where(
      and(eq(listings.kind, "fetched"), gt(listings.postedAt, new Date(now.getTime() - POSTED_WITHIN_MS))),
    )
    .orderBy(desc(listings.postedAt));
  const fitting = rows
    .filter(
      (l) => DEVELOPER.test(l.title) && !NOT_FOR_THEM.test(l.title) && hasFullDescription(l.description),
    )
    // Junior titles first; sort keeps each group newest first.
    .sort((a, b) => Number(JUNIOR.test(b.title)) - Number(JUNIOR.test(a.title)));
  const perCompany = new Map<string, number>();
  return fitting.filter((l) => {
    const n = perCompany.get(l.companyName) ?? 0;
    perCompany.set(l.companyName, n + 1);
    return n < PER_COMPANY;
  });
}
