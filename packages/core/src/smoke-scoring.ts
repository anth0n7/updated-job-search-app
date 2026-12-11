import { asc, eq } from "drizzle-orm";
import { createAiGateway, type AnthropicClients } from "./ai-gateway.ts";
import type { Clock } from "./clock.ts";
import type { Database } from "./db/client.ts";
import { aiUsage, matches } from "./db/schema.ts";
import { copyDemoSeed } from "./demo-accounts.ts";
import { insertHandAddedJobListing } from "./hand-added-job-listings.ts";
import type { Logger } from "./log.ts";
import { scoreJobListing } from "./match-scorer.ts";
import { createUserWithSession } from "./testing/accounts.ts";
import type { Viewer } from "./viewer.ts";

// Made up, like the sample User it is scored for (demo-seed/sample-user.ts). It asks for some things
// that User has, some they half have, and some they lack.
const SAMPLE_JOB_LISTING = {
  title: "Junior Frontend Developer",
  companyName: "Larkspur Robotics",
  locationText: "Remote (US)",
  workMode: "remote" as const,
  salaryText: "$68k – $80k",
  description: `Larkspur Robotics builds the dashboards that warehouse teams use to run their robots.

This is a fully remote role, open to anyone living in the United States.

Requirements
- Comfort building user interfaces in TypeScript and React
- 1+ years of professional web development experience
- Experience writing unit tests with Vitest or Jest
- Working knowledge of GraphQL
- Authorized to work in the United States
- Clear written communication

Nice to have
- Experience with Docker
- A degree in Computer Science or a related field`,
};

// Scores one sample Job Listing for one sample User and prints the Match and what it cost. The
// database must be a throwaway one: it gets the sample rows. Returns whether it was scored.
export async function smokeScoring(deps: {
  db: Database;
  clients: AnthropicClients;
  clock: Clock;
  logger: Logger;
  print: (line: string) => void;
}): Promise<boolean> {
  const { db, clients, clock, logger, print } = deps;
  const now = clock.now();
  const { userId } = await createUserWithSession(db, clock, { kind: "real" });
  const viewer: Viewer = { userId, name: "Sample User", kind: "real", expiresAt: null, createdAt: now };
  // The sample User's Profile and Resume.
  await copyDemoSeed(db, userId, now);
  const id = await db.transaction((tx) => insertHandAddedJobListing(tx, userId, SAMPLE_JOB_LISTING, now));

  const ai = createAiGateway({ db, clock, clients, logger });
  const result = await scoreJobListing({ db, ai, clock }, viewer, id, "smoke");

  const [match] = await db
    .select({ label: matches.label, checklist: matches.checklist })
    .from(matches)
    .where(eq(matches.jobListingId, id));
  if (match) {
    print(`Checklist: ${JSON.stringify(match.checklist, null, 2)}`);
    print(`Label: ${match.label}`);
  } else {
    const why = result.ok ? (result.refusal ?? result.jobListing.unscored?.reason) : result.refusal;
    print(`Not scored: ${why}`);
  }

  // One row per call: the scoring, and a retry if any quote wasn't found.
  const calls = await db.select().from(aiUsage).orderBy(asc(aiUsage.at));
  let total = 0;
  for (const c of calls) {
    // As the spending limits count it: a call that never ran costs nothing.
    const cost = c.status === "released" ? 0 : (c.actualCostMicroUsd ?? c.reservedCostMicroUsd);
    total += cost;
    const tokens = `${c.inputTokens ?? "?"} input, ${c.cachedInputTokens ?? "?"} cached, ${c.outputTokens ?? "?"} output tokens`;
    print(`Call (${c.purpose}, ${c.model}): ${dollars(cost)}; ${tokens}`);
  }
  print(`Cost: ${dollars(total)}`);
  return match !== undefined;
}

const dollars = (microUsd: number) => `$${(microUsd / 1_000_000).toFixed(6)}`;
