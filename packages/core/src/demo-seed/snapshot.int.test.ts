import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createLogger } from "../log.ts";
import {
  createFakeAnthropic,
  createFakeClock,
  createFakeJobSources,
  createTestDatabase,
  greenhouseJob,
  type FakeAnthropic,
  type FakeJobSources,
  type ScriptedReply,
  type TestDatabase,
} from "../testing/index.ts";
import { takeDemoSnapshot } from "./snapshot.ts";

let testDb: TestDatabase;
let sources: FakeJobSources;
let anthropic: FakeAnthropic;
beforeEach(async () => {
  testDb = await createTestDatabase();
  sources = createFakeJobSources();
  anthropic = createFakeAnthropic();
});
afterEach(async () => {
  await testDb.destroy();
});

const NOW = new Date("2026-12-01T12:00:00Z");
const ASKS_FOR_REACT = "Comfort building user interfaces in TypeScript and React";
const LONG_ENOUGH = "We build the dashboards warehouse teams use to run their robots. ".repeat(4);

// A Greenhouse job open to anyone in the US, with a full description that asks for React.
const remoteJob = (id: number, title: string, overrides: Record<string, unknown> = {}) =>
  greenhouseJob(id, {
    title,
    location: { name: "Remote - US" },
    content: `&lt;p&gt;${LONG_ENOUGH}&lt;/p&gt;&lt;ul&gt;&lt;li&gt;${ASKS_FOR_REACT}&lt;/li&gt;&lt;/ul&gt;`,
    first_published: "2026-11-29T12:00:00Z",
    ...overrides,
  });

// Haiku's checklist: the sample Resume has the React the listing asks for.
const HAS_REACT: ScriptedReply = {
  answer: {
    work: "target",
    location: "ok",
    locationQuote: "",
    contradictory: false,
    summary: "You have the React they ask for.",
    requirements: [
      {
        listingQuote: ASKS_FOR_REACT,
        kind: "skill",
        mustHave: true,
        yearsRequired: null,
        pastJobs: [],
        evidenceQuote: "Built internal dashboards in TypeScript and React",
        verdict: "met",
      },
    ],
  },
};

// The same, but the sample Resume doesn't have it.
const LACKS_REACT: ScriptedReply = {
  answer: {
    ...(HAS_REACT as { answer: object }).answer,
    summary: "You don't have the React they ask for.",
    requirements: [
      {
        listingQuote: ASKS_FOR_REACT,
        kind: "skill",
        mustHave: true,
        yearsRequired: null,
        pastJobs: [],
        evidenceQuote: "",
        verdict: "not_met",
      },
    ],
  },
};

function snapshot(count: number) {
  return takeDemoSnapshot({
    db: testDb.db,
    clients: anthropic.clients,
    clock: createFakeClock(NOW),
    fetcher: sources.fetcher,
    wait: async () => {},
    logger: createLogger(() => {}),
    print: () => {},
    companies: [
      {
        provider: "greenhouse",
        board: "larkspur",
        companyName: "Larkspur",
        companyDomain: "larkspur.example",
      },
    ],
    count,
  });
}

describe("taking the demo snapshot", () => {
  it("keeps a fetched Job Listing a junior developer could apply for, with its logo's domain and real Match", async () => {
    sources.answer("larkspur", {
      json: {
        jobs: [
          remoteJob(1, "Junior Frontend Engineer"),
          remoteJob(2, "Senior Frontend Engineer"),
          remoteJob(3, "Frontend Engineer", { content: "&lt;p&gt;Short.&lt;/p&gt;" }),
          remoteJob(4, "Optical Engineer I"),
          remoteJob(5, "Junior Web Developer", { location: { name: "Austin, TX" } }),
        ],
      },
    });
    anthropic.script(HAS_REACT);

    const listings = await snapshot(5);

    // Not for the sample User: the senior one, the one that isn't software, and the one in Austin, which
    // their Profile leaves out without asking Haiku. The short one can't be scored.
    expect(listings).toEqual([
      expect.objectContaining({
        title: "Junior Frontend Engineer",
        companyName: "Larkspur",
        companyDomain: "larkspur.example",
        postedHoursAgo: 48,
        match: expect.objectContaining({
          label: expect.any(String),
          isLoose: false,
          scoredBeforeProfileChange: false,
          checklist: expect.objectContaining({ summary: "You have the React they ask for." }),
        }),
      }),
    ]);
    expect(listings[0]!.description).toContain(ASKS_FOR_REACT);
    expect(anthropic.calls).toHaveLength(1);
  });

  it("scores twice as many as it keeps, junior titles first, and keeps the best Matches", async () => {
    sources.answer("larkspur", {
      json: {
        jobs: [
          remoteJob(1, "Frontend Engineer", { first_published: "2026-11-30T12:00:00Z" }),
          remoteJob(2, "Software Engineer, Early Career", { first_published: "2026-11-20T12:00:00Z" }),
          remoteJob(3, "Junior Web Developer", { first_published: "2026-11-10T12:00:00Z" }),
          remoteJob(4, "Associate Recruiter"),
        ],
      },
    });
    // The early-career one first, as the junior title it is, then the junior one.
    anthropic.script(LACKS_REACT, HAS_REACT);

    const listings = await snapshot(1);

    expect(listings.map((l) => l.title)).toEqual(["Junior Web Developer"]);
    expect(anthropic.calls).toHaveLength(2);
  });
});
