// The fictional junior developer every Demo Account starts as. Everything here is
// made up. Dates are offsets from the moment the Demo Account is created.
import type { SampleListingKey } from "./sample-job-listings.ts";

export const RESUME_EXTRACTED_TEXT = `Sam Rivera
Columbus, OH · sam.rivera@example.com · (614) 555-0142 · samrivera.example.dev

SUMMARY
Junior software developer with a B.S. in Computer Science and a six-month internship building internal tools in TypeScript and React.

EXPERIENCE
Software Developer Intern, Buckeye Logistics (Columbus, OH), June 2025 – December 2025
- Built internal dashboards in TypeScript and React used by the dispatch team
- Wrote REST endpoints in Node.js and Express backed by PostgreSQL
- Added unit tests with Vitest and fixed bugs reported by users

IT Help Desk Assistant (part-time), The Ohio State University, September 2022 – May 2024
- Answered support tickets and reset accounts for students and staff
- Wrote how-to guides for common support questions

PROJECTS
Budget Buddy: a budgeting app built in TypeScript and React with a Node.js API
- Deployed on Vercel with a PostgreSQL database and GitHub Actions CI
Trailhead: a hiking trail finder using a public maps API and responsive CSS layouts

EDUCATION
B.S. Computer Science, The Ohio State University, May 2025
Coursework: data structures and algorithms, databases, operating systems, software engineering

SKILLS
TypeScript, JavaScript, React, Node.js, Express, PostgreSQL, SQL, HTML, CSS, Git, Vitest, Python (one course)`;

// What the AI would see: contact details and the name replaced, city and state kept.
export const RESUME_REDACTED_TEXT = RESUME_EXTRACTED_TEXT.replace("Sam Rivera", "[NAME]")
  .replace("sam.rivera@example.com", "[EMAIL]")
  .replace("(614) 555-0142", "[PHONE]")
  .replace("samrivera.example.dev", "[URL]");

export const RESUME_FILE = {
  fileName: "Sam_Rivera_Resume.pdf",
  fileType: "application/pdf",
  sizeBytes: 48_213,
};

export const PROFILE = {
  homeCity: "Columbus",
  homeState: "OH",
  level: "entry",
  relatedRolesAllowed: true,
  targetTitles: ["Junior Software Engineer", "Frontend Developer", "Full-Stack Developer"],
  workModes: ["remote", "hybrid"],
  employmentTypes: ["full_time"],
  acceptablePlaces: ["Remote (US)", "Columbus, OH"],
};

// Skills with a quote came from the Resume; the rest were added on the Profile page.
export const SKILLS: { name: string; quote: string | null }[] = [
  ...[
    "TypeScript",
    "JavaScript",
    "React",
    "Node.js",
    "Express",
    "PostgreSQL",
    "SQL",
    "HTML",
    "CSS",
    "Git",
    "Vitest",
  ].map((name) => ({
    name,
    quote: "TypeScript, JavaScript, React, Node.js, Express, PostgreSQL, SQL, HTML, CSS, Git, Vitest",
  })),
  { name: "Python (one course)", quote: "Python (one course)" },
  { name: "Tailwind CSS", quote: null },
  { name: "Docker", quote: null },
  { name: "Figma", quote: null },
  { name: "Accessible forms (WCAG basics)", quote: null },
];

export const EXPERIENCE = [
  {
    title: "Software Developer Intern",
    organization: "Buckeye Logistics",
    field: "Software development",
    entryKind: "internship",
    startDate: "2025-06",
    endDate: "2025-12",
    partTime: false,
    quote: "Software Developer Intern, Buckeye Logistics (Columbus, OH), June 2025 – December 2025",
  },
  {
    title: "IT Help Desk Assistant",
    organization: "The Ohio State University",
    field: "IT support",
    entryKind: "professional",
    startDate: "2022-09",
    endDate: "2024-05",
    partTime: true,
    quote: "IT Help Desk Assistant (part-time), The Ohio State University, September 2022 – May 2024",
  },
];

export const EDUCATION = [
  {
    school: "The Ohio State University",
    credential: "B.S.",
    field: "Computer Science",
    endDate: "2025-05",
    quote: "B.S. Computer Science, The Ohio State University, May 2025",
  },
];

export const PROJECTS = [
  {
    name: "Budget Buddy",
    description: "A budgeting app built in TypeScript and React with a Node.js API, deployed on Vercel.",
    quote: "a budgeting app built in TypeScript and React with a Node.js API",
  },
  {
    name: "Trailhead",
    description: "A hiking trail finder using a public maps API and responsive CSS layouts.",
    quote: "a hiking trail finder using a public maps API and responsive CSS layouts",
  },
];

export const SAVED_SEARCHES = [
  {
    name: "Junior web dev, remote",
    keywords: "junior developer, frontend, full-stack",
    places: ["Remote (US)"],
    workModes: ["remote"],
    postedWithinDays: 14,
    lastViewedDaysAgo: 1,
  },
  {
    name: "Columbus area",
    keywords: "software engineer, developer",
    places: ["Columbus, OH"],
    workModes: ["hybrid", "on_site"],
    postedWithinDays: 30,
    lastViewedDaysAgo: 3,
  },
];

// Job Listings the sample User found elsewhere and added by hand. Private to
// each Demo Account's copy, and never scored in the demo.
export const HAND_ADDED_LISTINGS = {
  mapleStreet: {
    title: "Developer Apprentice",
    companyName: "Maple Street Co-op",
    locationText: "Columbus, OH",
    workMode: "hybrid",
    salaryText: "$24 – $28 / hr",
    description:
      "A paid apprenticeship on our member-services web team. Some programming experience, any language.",
    postedDaysAgo: 22,
  },
  northgate: {
    title: "QA Analyst",
    companyName: "Northgate Mutual",
    locationText: "United States",
    workMode: "remote",
    salaryText: null,
    description:
      "Test our policy portal by hand and with automated tests. Automate tests with Selenium or Playwright.",
    postedDaysAgo: 40,
  },
} as const;
export type HandAddedKey = keyof typeof HAND_ADDED_LISTINGS;

type Stage = "saved" | "applied" | "interviewing" | "offer" | "rejected" | "withdrawn";

export interface SampleApplication {
  listing: { sample: SampleListingKey } | { handAdded: HandAddedKey };
  resumeSent: boolean;
  // Oldest first; the last one is the current Stage.
  stages: { stage: Stage; daysAgo: number }[];
  notes: { body: string; daysAgo: number }[];
}

// About 10 Applications covering every Stage, with notes and history.
export const APPLICATIONS: SampleApplication[] = [
  {
    listing: { sample: "copperleafFrontend" },
    resumeSent: false,
    stages: [{ stage: "saved", daysAgo: 1 }],
    notes: [],
  },
  {
    listing: { sample: "tidewaterWeb" },
    resumeSent: false,
    stages: [{ stage: "saved", daysAgo: 2 }],
    notes: [{ body: "Ask Jordan whether the team uses React or Vue.", daysAgo: 2 }],
  },
  {
    listing: { sample: "brightlineJunior" },
    resumeSent: true,
    stages: [
      { stage: "saved", daysAgo: 4 },
      { stage: "applied", daysAgo: 3 },
    ],
    notes: [{ body: "Referral from Jamie. Mention the budgeting app.", daysAgo: 4 }],
  },
  {
    listing: { sample: "fernwoodFullStack" },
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
    listing: { sample: "harborviewFrontend" },
    resumeSent: true,
    stages: [
      { stage: "applied", daysAgo: 12 },
      { stage: "interviewing", daysAgo: 4 },
    ],
    notes: [{ body: "Take-home: build a small search page. Due Friday.", daysAgo: 4 }],
  },
  {
    listing: { sample: "orchardDataEngineer" },
    resumeSent: true,
    stages: [
      { stage: "applied", daysAgo: 28 },
      { stage: "interviewing", daysAgo: 20 },
      { stage: "offer", daysAgo: 6 },
    ],
    notes: [{ body: "Offer: $82k, answer by the end of next week.", daysAgo: 6 }],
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
    listing: { sample: "lumenFreight" },
    resumeSent: true,
    stages: [
      { stage: "applied", daysAgo: 25 },
      { stage: "rejected", daysAgo: 21 },
    ],
    notes: [{ body: "Rejected: they want 3+ years. Try again next year.", daysAgo: 21 }],
  },
  {
    listing: { sample: "pinecrestReact" },
    resumeSent: false,
    stages: [
      { stage: "applied", daysAgo: 24 },
      { stage: "withdrawn", daysAgo: 20 },
    ],
    notes: [{ body: "Contract only. Not for me.", daysAgo: 20 }],
  },
];
