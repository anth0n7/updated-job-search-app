// What a new Demo Account is seeded with, besides the sample User's Profile and Resume
// (sample-user.ts). Visitors get the real set; tests use the fictional one, written to fit them, so a
// fresh snapshot (npm run demo:snapshot) doesn't change what they check.
import realJobListings from "./real-job-listings.json" with { type: "json" };
import { SAMPLE_JOB_LISTINGS, type SampleListing } from "./sample-job-listings.ts";
import { APPLICATIONS, HAND_ADDED_LISTINGS, type SampleApplication } from "./sample-user.ts";
import type { RealSampleListing } from "./snapshot.ts";

// Shared by every Demo Account, with the sample User's stored Match.
export type SharedSampleListing = RealSampleListing;

// One the sample User added by hand: private to each Demo Account's copy. With a Match, it's shown
// scored; without one, it says it isn't scored in the demo.
export interface HandAddedSample {
  title: string;
  companyName: string;
  locationText: string;
  workMode: "remote" | "hybrid" | "on_site";
  salaryText: string | null;
  description: string;
  postedDaysAgo: number;
  match?: SampleListing["match"];
}

export interface DemoApplication extends Omit<SampleApplication, "listing"> {
  listing: { shared: string } | { handAdded: string };
}

export interface DemoSeed {
  listings: SharedSampleListing[];
  handAdded: Record<string, HandAddedSample>;
  applications: DemoApplication[];
}

const fictional = (l: SampleListing): SharedSampleListing => ({ ...l, companyDomain: null });

export const FICTIONAL_DEMO_SEED: DemoSeed = {
  listings: Object.values(SAMPLE_JOB_LISTINGS).map(fictional),
  handAdded: HAND_ADDED_LISTINGS,
  applications: APPLICATIONS.map(({ listing, ...a }) => ({
    ...a,
    listing: "sample" in listing ? { shared: SAMPLE_JOB_LISTINGS[listing.sample].id } : listing,
  })),
};

// A fictional Job Listing, as one the sample User added by hand, keeping its Match.
function addedByHand(l: SampleListing): HandAddedSample {
  return {
    title: l.title,
    companyName: l.companyName,
    locationText: l.locationText,
    workMode: l.workMode,
    salaryText: l.salaryText,
    description: l.description,
    postedDaysAgo: Math.round(l.postedHoursAgo / 24),
    match: l.match,
  };
}

const REAL_LISTINGS = realJobListings as RealSampleListing[];
// The nth real Job Listing, best Match first, as the snapshot saved them. After a new snapshot, check
// that each Application below still reads right for the Job Listing it lands on.
const real = (n: number) => ({ shared: REAL_LISTINGS[n - 1]!.id });

export const REAL_DEMO_SEED: DemoSeed = {
  listings: REAL_LISTINGS,
  // Real scoring of one Resume rarely gives these, so the sample User added them by hand. Like every
  // hand-added Job Listing, they're on the Applications page, not in the Jobs feed.
  handAdded: {
    ...HAND_ADDED_LISTINGS,
    checkThis: addedByHand(SAMPLE_JOB_LISTINGS.graniteRidgeContract),
    beforeProfileChange: addedByHand(SAMPLE_JOB_LISTINGS.silverpineNewGrad),
    loose: addedByHand(SAMPLE_JOB_LISTINGS.prairieAppDev),
  },
  applications: [
    ...(["checkThis", "beforeProfileChange", "loose"] as const).map((key) => ({
      listing: { handAdded: key },
      resumeSent: false,
      stages: [{ stage: "saved" as const, daysAgo: 1 }],
      notes: [],
    })),
    {
      listing: real(4),
      resumeSent: false,
      stages: [{ stage: "saved", daysAgo: 1 }],
      notes: [],
    },
    {
      listing: real(5),
      resumeSent: false,
      stages: [{ stage: "saved", daysAgo: 2 }],
      notes: [{ body: "Ask Jordan what the team's stack looks like.", daysAgo: 2 }],
    },
    {
      listing: real(1),
      resumeSent: true,
      stages: [
        { stage: "saved", daysAgo: 4 },
        { stage: "applied", daysAgo: 3 },
      ],
      notes: [{ body: "Referral from Jamie. Mention the budgeting app.", daysAgo: 4 }],
    },
    {
      listing: real(6),
      resumeSent: true,
      stages: [{ stage: "applied", daysAgo: 5 }],
      notes: [],
    },
    {
      listing: { handAdded: "mapleStreet" },
      resumeSent: true,
      stages: [
        { stage: "saved", daysAgo: 20 },
        { stage: "applied", daysAgo: 18 },
        { stage: "interviewing", daysAgo: 2 },
      ],
      notes: [{ body: "Phone screen Tuesday 10am with Priya.", daysAgo: 2 }],
    },
    {
      listing: real(3),
      resumeSent: true,
      stages: [
        { stage: "applied", daysAgo: 8 },
        { stage: "interviewing", daysAgo: 4 },
      ],
      notes: [{ body: "Take-home: build a small API. Due Friday.", daysAgo: 4 }],
    },
    {
      listing: real(2),
      resumeSent: true,
      stages: [
        { stage: "applied", daysAgo: 18 },
        { stage: "interviewing", daysAgo: 12 },
        { stage: "offer", daysAgo: 3 },
      ],
      notes: [{ body: "Offer: $82k, answer by the end of next week.", daysAgo: 3 }],
    },
    {
      listing: { handAdded: "northgate" },
      resumeSent: true,
      stages: [
        { stage: "applied", daysAgo: 30 },
        { stage: "rejected", daysAgo: 16 },
      ],
      notes: [],
    },
    {
      listing: real(13),
      resumeSent: true,
      stages: [
        { stage: "applied", daysAgo: 2 },
        { stage: "rejected", daysAgo: 1 },
      ],
      notes: [{ body: "Rejected: they want 3+ years. Try again next year.", daysAgo: 1 }],
    },
    {
      listing: real(22),
      resumeSent: false,
      stages: [
        { stage: "applied", daysAgo: 10 },
        { stage: "withdrawn", daysAgo: 7 },
      ],
      notes: [{ body: "Mostly build tooling. Not what I'm after.", daysAgo: 7 }],
    },
  ],
};
