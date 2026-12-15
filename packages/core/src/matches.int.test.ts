import type { Checklist, ChecklistRequirement } from "@ardua/shared";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { jobListings } from "./db/schema.ts";
import { getJobDetails, listJobsFeed } from "./job-listings.ts";
import { saveMatch } from "./matches.ts";
import {
  createFakeClock,
  createTestDatabase,
  createUserWithSession,
  type TestDatabase,
} from "./testing/index.ts";
import type { Viewer } from "./viewer.ts";

let testDb: TestDatabase;
const clock = createFakeClock(new Date("2026-12-01T12:00:00Z"));
const HOUR_MS = 60 * 60 * 1000;

beforeAll(async () => {
  testDb = await createTestDatabase();
});
afterAll(async () => {
  await testDb.destroy();
});

async function user(): Promise<Viewer> {
  const { userId } = await createUserWithSession(testDb.db, clock, { kind: "real" });
  return { userId, name: "Test", kind: "real", expiresAt: null, createdAt: clock.now() };
}

function requirement(
  verdict: ChecklistRequirement["verdict"],
  extra: Partial<ChecklistRequirement> = {},
): ChecklistRequirement {
  return {
    kind: "skill",
    mustHave: true,
    yearsRequired: null,
    yearsShown: null,
    verdict,
    listingQuote: "TypeScript",
    evidenceQuote: "",
    evidenceSource: "none",
    verified: true,
    ...extra,
  };
}

function checklist(over: Partial<Checklist> = {}): Checklist {
  return {
    version: 1,
    work: "target",
    location: "ok",
    locationQuote: "",
    contradictory: false,
    summary: "",
    requirements: [],
    ...over,
  };
}

// A fetched Job Listing posted `hoursAgo` before now, with the User's Match saved for it.
async function matched(
  viewer: Viewer,
  title: string,
  match: { checklist?: Checklist; scoredBeforeProfileChange?: boolean },
  hoursAgo = 1,
) {
  const [row] = await testDb.db
    .insert(jobListings)
    .values({
      title,
      companyName: "Acme",
      kind: "fetched",
      postedAt: new Date(clock.now().getTime() - hoursAgo * HOUR_MS),
      createdAt: clock.now(),
    })
    .returning({ id: jobListings.id });
  await saveMatch(testDb.db, {
    userId: viewer.userId,
    jobListingId: row!.id,
    isLoose: false,
    resumeId: null,
    checklist: match.checklist ?? checklist(),
    scoredBeforeProfileChange: match.scoredBeforeProfileChange ?? false,
    scoredAt: clock.now(),
  });
  return row!.id;
}

const feed = (viewer: Viewer, tab: "for-you" | "new" | "not-for-you" = "for-you") =>
  listJobsFeed(testDb.db, viewer, tab, clock.now());
const titles = async (viewer: Viewer, tab?: "for-you" | "not-for-you") =>
  (await feed(viewer, tab)).jobListings.map((c) => c.title);

describe("a saved Match, as the User sees it", () => {
  it("orders For you by label, then target roles, then fewest missed must-haves, then newest", async () => {
    const viewer = await user();
    const met = requirement("met");
    const partial = requirement("partial");
    const twoMissed = checklist({ requirements: [met, met, partial, partial] });
    await matched(viewer, "Good, target, two missed, older", { checklist: twoMissed }, 10);
    await matched(viewer, "Good, related", { checklist: checklist({ work: "related" }) }, 1);
    await matched(
      viewer,
      "Good, target, three missed",
      { checklist: checklist({ requirements: [met, met, met, partial, partial, partial] }) },
      1,
    );
    await matched(viewer, "Good, target, two missed, newer", { checklist: twoMissed }, 2);
    await matched(
      viewer,
      "Strong, target, one missed",
      { checklist: checklist({ requirements: [met, partial] }) },
      20,
    );
    // Only must-haves the User was judged on count as missed: a nice-to-have, a soft trait
    // and a quote that couldn't be verified don't, so this ranks with "two missed".
    await matched(
      viewer,
      "Good, target, two missed and uncounted misses, oldest",
      {
        checklist: checklist({
          requirements: [
            met,
            met,
            partial,
            partial,
            requirement("not_met", { mustHave: false }),
            requirement("not_met", { kind: "soft" }),
            requirement("partial", { verified: false }),
          ],
        }),
      },
      30,
    );

    expect(await titles(viewer)).toEqual([
      "Strong, target, one missed",
      "Good, target, two missed, newer",
      "Good, target, two missed, older",
      "Good, target, two missed and uncounted misses, oldest",
      "Good, target, three missed",
      "Good, related",
    ]);
  });

  it("puts only a location conflict under Probably not for you, with the listing's words", async () => {
    const viewer = await user();
    await matched(viewer, "Conflict", {
      checklist: checklist({ location: "conflict", locationQuote: "On-site in Denver, 5 days a week" }),
    });
    await matched(viewer, "Unclear location", { checklist: checklist({ location: "unclear" }) });
    await matched(viewer, "Fine", {});

    const notForYou = await feed(viewer, "not-for-you");
    expect(notForYou.jobListings.map((c) => [c.title, c.match!.conflictQuote])).toEqual([
      ["Conflict", "On-site in Denver, 5 days a week"],
    ]);
    expect((await titles(viewer)).sort()).toEqual(["Fine", "Unclear location"]);
    expect(notForYou.counts).toEqual({ "for-you": 2, new: 2, "not-for-you": 1 });
  });

  it("shows the same warning tags on the card and in the Match tab", async () => {
    const viewer = await user();
    const ids = {
      location: await matched(viewer, "Unclear location", { checklist: checklist({ location: "unclear" }) }),
      contradictory: await matched(viewer, "Contradictory", {
        checklist: checklist({ contradictory: true }),
      }),
      stale: await matched(viewer, "Stale", { scoredBeforeProfileChange: true }),
      fine: await matched(viewer, "Fine", {}),
    };
    const cards = Object.fromEntries((await feed(viewer)).jobListings.map((c) => [c.id, c.match!.warnings]));
    const expected = {
      location: ["Check location"],
      contradictory: ["Check this"],
      stale: ["Scored before your Profile changed"],
      fine: [],
    };

    for (const [key, id] of Object.entries(ids)) {
      const warnings = expected[key as keyof typeof expected];
      expect(cards[id]).toEqual(warnings);
      expect((await getJobDetails(testDb.db, viewer, id))!.match!.warnings).toEqual(warnings);
    }
  });

  it("counts only judged must-haves in the Match tab", async () => {
    const viewer = await user();
    const id = await matched(viewer, "Mixed", {
      checklist: checklist({
        requirements: [
          requirement("met"),
          requirement("partial"),
          requirement("not_met", { verified: false }),
          requirement("not_met", { mustHave: false }),
          requirement("met", { kind: "soft" }),
        ],
      }),
    });

    const match = (await getJobDetails(testDb.db, viewer, id))!.match!;
    expect(match.counts).toEqual({ met: 1, partial: 1, notMet: 0, unknown: 1 });
    expect(match.requirements.map((r) => [r.verdict, r.countsTowardLabel])).toEqual([
      ["met", true],
      ["partial", true],
      ["unknown", true],
      ["not_met", false],
      ["met", false],
    ]);
  });

  it("replaces the earlier Match when a Job Listing is scored again", async () => {
    const viewer = await user();
    const id = await matched(viewer, "Rescored", {
      checklist: checklist({ location: "conflict", requirements: [requirement("not_met")] }),
    });
    await saveMatch(testDb.db, {
      userId: viewer.userId,
      jobListingId: id,
      isLoose: false,
      resumeId: null,
      checklist: checklist(),
      scoredBeforeProfileChange: false,
      scoredAt: clock.now(),
    });

    const forYou = await feed(viewer);
    expect(forYou.jobListings.map((c) => [c.title, c.match!.label])).toEqual([["Rescored", "strong"]]);
    expect(forYou.counts["not-for-you"]).toBe(0);
  });

  it("doesn't make a Job Listing New again when it's scored again", async () => {
    const viewer = await user();
    const id = await matched(viewer, "Seen before", {});
    const newTitles = async () => (await feed(viewer, "new")).jobListings.map((c) => c.title);
    expect(await newTitles()).toEqual(["Seen before"]);

    clock.advance(5 * HOUR_MS);
    expect(await newTitles()).toEqual([]);
    clock.advance(10 * 60 * 1000);
    await saveMatch(testDb.db, {
      userId: viewer.userId,
      jobListingId: id,
      isLoose: false,
      resumeId: null,
      checklist: checklist(),
      scoredBeforeProfileChange: false,
      scoredAt: clock.now(),
    });

    clock.advance(5 * HOUR_MS);
    expect(await newTitles()).toEqual([]);
  });
});
