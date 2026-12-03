// The sample Job Listings: one read-only set from fictional companies, seen only by
// Demo Accounts. Each carries the sample User's stored Match, so the demo never calls
// the AI for these. The checklists are written in exactly the shape the AI returns
// (the shared `checklist` schema); they stand in for the saved Haiku run until one is
// recorded with the Match scorer, which can replace them without other changes. Together they cover every Match label
// and special case: Check location, Check this, Couldn't verify, From your Profile,
// Scored before your Profile changed, a Loose Match, soft traits, and Probably not for you.
//
// Each Job Listing's description is built from its quotes, so every listing quote
// appears in the listing; evidence quotes come from the sample Resume or Profile.
import { CHECKLIST_VERSION, type Checklist, type ChecklistRequirement, type MatchLabel } from "@ardua/shared";

type WorkMode = "remote" | "hybrid" | "on_site";

export interface SampleListing {
  // Fixed, so the shared set is updated in place rather than duplicated.
  id: string;
  title: string;
  companyName: string;
  locationText: string;
  workMode: WorkMode;
  salaryText: string | null;
  description: string;
  postedHoursAgo: number;
  match: {
    label: MatchLabel;
    isLoose: boolean;
    scoredBeforeProfileChange: boolean;
    checklist: Checklist;
  };
}

// Resume lines quoted as evidence (exact words from the redacted Resume).
const R = {
  dashboards: "Built internal dashboards in TypeScript and React used by the dispatch team",
  api: "Wrote REST endpoints in Node.js and Express backed by PostgreSQL",
  tests: "Added unit tests with Vitest and fixed bugs reported by users",
  helpDesk: "Answered support tickets and reset accounts for students and staff",
  docs: "Wrote how-to guides for common support questions",
  budget: "a budgeting app built in TypeScript and React with a Node.js API",
  deploy: "Deployed on Vercel with a PostgreSQL database and GitHub Actions CI",
  css: "a hiking trail finder using a public maps API and responsive CSS layouts",
  degree: "B.S. Computer Science, The Ohio State University, May 2025",
  coursework:
    "Coursework: data structures and algorithms, databases, operating systems, software engineering",
  skills: "TypeScript, JavaScript, React, Node.js, Express, PostgreSQL, SQL, HTML, CSS, Git, Vitest",
  python: "Python (one course)",
  intern: "Software Developer Intern, Buckeye Logistics (Columbus, OH), June 2025 – December 2025",
  summary: "Junior software developer with a B.S. in Computer Science",
} as const;

// Profile facts the sample User added by hand (not on the Resume).
const P = {
  tailwind: "Tailwind CSS",
  docker: "Docker",
  figma: "Figma",
  a11y: "Accessible forms (WCAG basics)",
} as const;

type Kind = ChecklistRequirement["kind"];
type Verdict = ChecklistRequirement["verdict"];

interface ReqOptions {
  from?: "resume" | "profile";
  unverified?: boolean;
  years?: [required: number, shown: number];
  nice?: boolean;
}

function req(kind: Kind, verdict: Verdict, listingQuote: string, evidenceQuote = "", o: ReqOptions = {}) {
  const evidenceSource = evidenceQuote ? (o.from ?? "resume") : "none";
  return {
    kind,
    mustHave: kind !== "soft" && !o.nice,
    yearsRequired: o.years?.[0] ?? null,
    yearsShown: o.years?.[1] ?? null,
    verdict,
    listingQuote,
    evidenceQuote,
    evidenceSource,
    verified: !o.unverified,
  } satisfies ChecklistRequirement;
}

interface ListingInput {
  n: number;
  title: string;
  companyName: string;
  locationText: string;
  workMode: WorkMode;
  salaryText?: string;
  postedHoursAgo: number;
  intro: string;
  label: MatchLabel;
  work: Checklist["work"];
  location?: Checklist["location"];
  locationQuote?: string;
  contradictory?: boolean;
  loose?: boolean;
  scoredBeforeProfileChange?: boolean;
  summary: string;
  requirements: ChecklistRequirement[];
}

function listing(i: ListingInput): SampleListing {
  const quotes = i.requirements.map((r) => `- ${r.listingQuote}`).join("\n");
  const where = i.locationQuote ? `\n\n${i.locationQuote}` : "";
  return {
    id: `5a3b1e00-0000-4000-8000-${String(i.n).padStart(12, "0")}`,
    title: i.title,
    companyName: i.companyName,
    locationText: i.locationText,
    workMode: i.workMode,
    salaryText: i.salaryText ?? null,
    description: `${i.intro}${where}\n\nWhat we're looking for:\n${quotes}`,
    postedHoursAgo: i.postedHoursAgo,
    match: {
      label: i.label,
      isLoose: i.loose ?? false,
      scoredBeforeProfileChange: i.scoredBeforeProfileChange ?? false,
      checklist: {
        version: CHECKLIST_VERSION,
        work: i.work,
        location: i.location ?? "ok",
        locationQuote: i.locationQuote ?? "",
        contradictory: i.contradictory ?? false,
        summary: i.summary,
        requirements: i.requirements,
      },
    },
  };
}

const remoteUS = "This role is fully remote for anyone based in the United States.";

export const SAMPLE_JOB_LISTINGS = {
  // ---- Strong ------------------------------------------------------------
  brightlineJunior: listing({
    n: 1,
    title: "Junior Software Engineer",
    companyName: "Brightline Health",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$78k – $92k",
    postedHoursAgo: 2,
    intro: "Join the patient scheduling team and ship features used by 300 clinics.",
    locationQuote: remoteUS,
    label: "strong",
    work: "target",
    summary: "A target role where you meet every must-have but one, which you partly meet.",
    requirements: [
      req("skill", "met", "Experience with TypeScript and modern JavaScript", R.dashboards),
      req("skill", "met", "You've built user interfaces in React", R.budget),
      req("skill", "partial", "Comfortable writing SQL against Postgres in production", R.api),
      req("credential", "met", "BS in Computer Science or a related field", R.degree),
      req("soft", "met", "Clear written communication", R.docs),
    ],
  }),
  harborviewFrontend: listing({
    n: 2,
    title: "Frontend Developer I",
    companyName: "Harborview Software",
    locationText: "Columbus, OH",
    workMode: "hybrid",
    salaryText: "$70k – $84k",
    postedHoursAgo: 9,
    intro: "Build the booking screens for our marina management app.",
    locationQuote: "Hybrid: two days a week in our Columbus office.",
    label: "strong",
    work: "target",
    summary: "A target role in Columbus where every must-have is met.",
    requirements: [
      req("skill", "met", "Strong React and TypeScript fundamentals", R.dashboards),
      req("skill", "met", "Responsive layouts with modern CSS", R.css),
      req("skill", "met", "Write unit tests for the code you ship", R.tests),
      req("skill", "unknown", "Familiarity with design systems is a plus", "", { nice: true }),
    ],
  }),
  kestrelAssociate: listing({
    n: 3,
    title: "Associate Software Engineer",
    companyName: "Kestrel Payments",
    locationText: "Remote (US)",
    workMode: "remote",
    salaryText: "$85,000 – $98,000",
    postedHoursAgo: 26,
    intro: "Help merchants get paid faster. You'll pair with a senior engineer every day.",
    locationQuote: remoteUS,
    label: "strong",
    work: "target",
    summary: "A target role where every must-have is met; the soft traits are shown but don't count.",
    requirements: [
      req("skill", "met", "Build and maintain REST APIs in Node.js", R.api),
      req("skill", "met", "Working knowledge of relational databases", R.coursework),
      req("experience", "met", "Internship or project experience building web apps", R.intern),
      req("soft", "unknown", "A strong sense of ownership"),
      req("soft", "unknown", "Curiosity and a growth mindset"),
    ],
  }),
  fernwoodFullStack: listing({
    n: 4,
    title: "Full-Stack Developer, Early Career",
    companyName: "Fernwood Learning",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$75,000 – $90,000 per year",
    postedHoursAgo: 50,
    intro: "Fernwood builds reading tools for middle schools. Our stack is React, Node.js and Postgres.",
    locationQuote: remoteUS,
    label: "strong",
    work: "target",
    summary: "A target role; one skill is backed by your Profile rather than your Resume.",
    requirements: [
      req("skill", "met", "React on the front end and Node.js on the back end", R.budget),
      req("skill", "met", "Styling with Tailwind CSS", P.tailwind, { from: "profile" }),
      req("skill", "met", "Accessible, keyboard-friendly interfaces", P.a11y, { from: "profile" }),
      req("skill", "partial", "Deploying and monitoring production services", R.deploy),
    ],
  }),
  lakeshoreWeb: listing({
    n: 5,
    title: "Junior Web Developer",
    companyName: "Lakeshore Analytics",
    locationText: "Columbus, OH",
    workMode: "hybrid",
    postedHoursAgo: 96,
    intro: "Maintain the dashboards our customers use to track shipments.",
    locationQuote: "Hybrid in Columbus, Ohio, three days a week.",
    label: "strong",
    work: "target",
    summary: "A target role; one piece of evidence couldn't be verified, so it counts as unknown.",
    requirements: [
      req("skill", "met", "Build data dashboards in React", R.dashboards),
      req("skill", "met", "Write SQL queries for reporting", R.skills),
      req(
        "skill",
        "unknown",
        "Some exposure to AWS or another cloud provider",
        "Deployed services to AWS Lambda",
        {
          unverified: true,
        },
      ),
      req("credential", "met", "Degree in computer science or equivalent experience", R.degree),
    ],
  }),
  silverpineNewGrad: listing({
    n: 6,
    title: "Software Engineer I (New Grad)",
    companyName: "Silverpine Robotics",
    locationText: "Remote (US)",
    workMode: "remote",
    salaryText: "$95k – $110k",
    postedHoursAgo: 140,
    intro: "Write the web tools our field technicians use to configure warehouse robots.",
    locationQuote: remoteUS,
    scoredBeforeProfileChange: true,
    label: "strong",
    work: "target",
    summary: "A target role scored before your last Profile edit.",
    requirements: [
      req("credential", "met", "Recent graduate with a degree in computer science", R.degree),
      req("skill", "met", "Solid grasp of data structures and algorithms", R.coursework),
      req("skill", "partial", "Experience with containers such as Docker", P.docker, { from: "profile" }),
    ],
  }),

  // ---- Good --------------------------------------------------------------
  copperleafFrontend: listing({
    n: 7,
    title: "Frontend Developer",
    companyName: "Copperleaf Studio",
    locationText: "Austin, TX",
    workMode: "hybrid",
    salaryText: "$70k – $85k",
    postedHoursAgo: 5,
    intro: "Copperleaf designs storefronts for independent bookshops.",
    location: "unclear",
    locationQuote: "Hybrid, with occasional visits to our Austin office.",
    label: "good",
    work: "target",
    summary: "A target role with two partial must-haves, in a city outside your acceptable places.",
    requirements: [
      req("skill", "met", "Strong React fundamentals", R.budget),
      req("skill", "partial", "Deep knowledge of CSS and WCAG accessibility", P.a11y, { from: "profile" }),
      req("skill", "partial", "Write unit tests with Jest or Vitest", R.tests),
      req("skill", "met", "Turn Figma designs into working pages", P.figma, { from: "profile" }),
    ],
  }),
  northwindAssociate: listing({
    n: 8,
    title: "Associate Full-Stack Engineer",
    companyName: "Northwind Labs",
    locationText: "Worldwide",
    workMode: "remote",
    postedHoursAgo: 20,
    intro: "Northwind runs the scheduling platform behind 40 food banks.",
    locationQuote: "Remote from anywhere in the world.",
    label: "good",
    work: "target",
    summary: "A target role where you meet half the must-haves and partly meet the rest.",
    requirements: [
      req("skill", "met", "Node.js and Express APIs", R.api),
      req("skill", "met", "React on the front end", R.dashboards),
      req("experience", "partial", "1+ years building web applications professionally", R.intern, {
        years: [1, 0.5],
      }),
      req("skill", "partial", "Comfortable with CI/CD pipelines", R.deploy),
    ],
  }),
  orchardDataEngineer: listing({
    n: 9,
    title: "Junior Data Engineer",
    companyName: "Orchard Analytics",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$80k – $95k",
    postedHoursAgo: 30 * 24,
    intro: "Move farm sensor data from the field into our warehouse.",
    locationQuote: remoteUS,
    label: "good",
    work: "related",
    summary: "A related role where the must-haves are met or partly met.",
    requirements: [
      req("skill", "met", "Strong SQL skills", R.skills),
      req("skill", "met", "Experience with PostgreSQL", R.api),
      req("skill", "partial", "Python for ETL pipelines", R.python),
    ],
  }),
  riverbendQa: listing({
    n: 10,
    title: "QA Automation Engineer I",
    companyName: "Riverbend Insurance",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$68k – $80k",
    postedHoursAgo: 34,
    intro: "Keep our claims portal working with fast, reliable automated tests.",
    locationQuote: remoteUS,
    label: "good",
    work: "related",
    summary: "A related role where you meet most must-haves.",
    requirements: [
      req("skill", "met", "Write automated tests in JavaScript or TypeScript", R.tests),
      req("skill", "partial", "End-to-end testing with Playwright or Cypress", R.tests),
      req("skill", "met", "Use Git and pull requests every day", R.skills),
    ],
  }),
  clearwaterSupport: listing({
    n: 11,
    title: "Technical Support Engineer",
    companyName: "Clearwater Cloud",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$60k – $70k",
    postedHoursAgo: 60,
    intro: "Help customers get the most out of our hosting platform.",
    locationQuote: remoteUS,
    label: "good",
    work: "related",
    summary: "A related role that matches your help desk experience.",
    requirements: [
      req("experience", "met", "Experience answering customer support tickets", R.helpDesk),
      req("skill", "met", "Write clear help center articles", R.docs),
      req("skill", "partial", "Read and debug basic SQL", R.skills),
    ],
  }),
  tidewaterWeb: listing({
    n: 12,
    title: "Web Developer",
    companyName: "Tidewater Credit Union",
    locationText: "Columbus, OH",
    workMode: "hybrid",
    salaryText: "$65k – $75k",
    postedHoursAgo: 44,
    intro: "Own the member-facing website of a local credit union.",
    locationQuote: "Hybrid at our Columbus branch office.",
    label: "good",
    work: "target",
    summary: "A target role with two partial must-haves.",
    requirements: [
      req("skill", "met", "HTML, CSS and JavaScript", R.skills),
      req("skill", "partial", "Experience with a content management system", R.dashboards),
      req("skill", "partial", "Website accessibility audits", P.a11y, { from: "profile" }),
      req("skill", "met", "Working with a small team using Git", R.skills),
    ],
  }),
  graniteRidgeContract: listing({
    n: 13,
    title: "Software Developer",
    companyName: "Granite Ridge Consulting",
    locationText: "Remote",
    workMode: "remote",
    postedHoursAgo: 70,
    intro: "Build client web apps on a small consulting team. This is a fully remote role.",
    location: "unclear",
    contradictory: true,
    locationQuote: "You must be in our Dayton office three days a week.",
    label: "good",
    work: "target",
    summary: "A target role, but the listing says it is fully remote and also requires office days.",
    // This Match shows every marker at once: Check location, Check this, From your
    // Profile, Couldn't verify, and a soft trait that doesn't count.
    requirements: [
      req("skill", "met", "Build web apps with React and Node.js", R.budget),
      req("skill", "partial", "Talk directly with clients about requirements", R.helpDesk),
      req("skill", "partial", "Deploy apps to the cloud", R.deploy),
      req("skill", "met", "Write maintainable, tested code", R.tests),
      req("skill", "met", "Style client sites with Tailwind CSS", P.tailwind, { from: "profile" }),
      req("skill", "met", "Experience with GraphQL APIs", "Built GraphQL APIs for a retail client", {
        unverified: true,
      }),
      req("soft", "unknown", "Calm and friendly with clients"),
    ],
  }),
  signalwaveAdvocate: listing({
    n: 14,
    title: "Junior Developer Advocate",
    companyName: "Signalwave",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$72k – $86k",
    postedHoursAgo: 110,
    intro: "Write tutorials and sample apps for our messaging API.",
    locationQuote: remoteUS,
    label: "good",
    work: "related",
    summary: "A related role that uses your writing and coding experience.",
    requirements: [
      req("skill", "met", "Write clear technical tutorials", R.docs),
      req("skill", "met", "Build sample apps in JavaScript", R.budget),
      req("soft", "unknown", "Enjoy speaking at meetups"),
    ],
  }),
  quillonFrontend: listing({
    n: 30,
    title: "Junior Frontend Engineer",
    companyName: "Quillon Health",
    locationText: "Remote (US)",
    workMode: "remote",
    postedHoursAgo: 1,
    intro: "Build the patient intake forms used by our partner clinics.",
    locationQuote: remoteUS,
    label: "good",
    work: "target",
    summary: "A target role with two partial must-haves.",
    requirements: [
      req("skill", "met", "React and TypeScript", R.dashboards),
      req("skill", "partial", "Complex, accessible forms", P.a11y, { from: "profile" }),
      req("skill", "partial", "Experience with healthcare data standards", R.api),
      req("skill", "met", "Testing with Vitest or Jest", R.tests),
    ],
  }),

  // ---- Possible (a Loose Match, judged from the Profile alone) ------------
  prairieAppDev: listing({
    n: 15,
    title: "Junior Application Developer",
    companyName: "Prairie State Bank",
    locationText: "Columbus, OH",
    workMode: "on_site",
    salaryText: "$62k – $72k",
    postedHoursAgo: 36,
    intro: "Maintain internal banking applications on a team of six.",
    locationQuote: "On-site at our downtown Columbus headquarters.",
    loose: true,
    label: "possible",
    work: "target",
    summary: "Judged from your Profile alone, as it would be without a Resume: nothing rules it out.",
    requirements: [
      req("skill", "met", "Experience with JavaScript frameworks", "React", { from: "profile" }),
      req("experience", "unknown", "Some experience supporting business users"),
    ],
  }),

  // ---- Stretch -----------------------------------------------------------
  halcyonNewGrad: listing({
    n: 16,
    title: "Software Engineer, New Grad",
    companyName: "Halcyon Data",
    locationText: "New York, NY",
    workMode: "hybrid",
    salaryText: "$110k – $125k",
    postedHoursAgo: 30,
    intro: "Work on the query engine behind our analytics product.",
    location: "unclear",
    locationQuote: "Based in NYC; remote considered for exceptional candidates.",
    label: "stretch",
    work: "target",
    summary: "One must-have isn't met, and the location may not work for you.",
    requirements: [
      req("skill", "not_met", "Proficient in Python"),
      req("skill", "met", "Strong data structures and algorithms", R.coursework),
      req("credential", "met", "BS in Computer Science", R.degree),
    ],
  }),
  pinecrestReact: listing({
    n: 17,
    title: "React Developer (Contract)",
    companyName: "Pinecrest Media",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$45 – $55 / hr",
    postedHoursAgo: 26 * 24,
    intro: "A six-month contract building our video publishing tools.",
    locationQuote: remoteUS,
    label: "stretch",
    work: "related",
    summary: "More must-haves are partly met than fully met.",
    requirements: [
      req("skill", "partial", "React Native for iOS and Android", R.budget),
      req("skill", "partial", "State management with Redux Toolkit", R.dashboards),
      req("skill", "met", "Work from Figma files", P.figma, { from: "profile" }),
    ],
  }),
  bluegillMobile: listing({
    n: 18,
    title: "Junior Mobile Developer",
    companyName: "Bluegill Apps",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$70k – $82k",
    postedHoursAgo: 18,
    intro: "Build the iPhone app for our fishing-trip planner.",
    locationQuote: remoteUS,
    label: "stretch",
    work: "related",
    summary: "One must-have, Swift, isn't on your Resume or Profile.",
    requirements: [
      req("skill", "not_met", "Build iOS apps in Swift"),
      req("skill", "met", "Consume REST APIs", R.api),
      req("skill", "met", "Use Git for version control", R.skills),
    ],
  }),
  redwoodFreight: listing({
    n: 19,
    title: "Software Engineer",
    companyName: "Redwood Freight Tech",
    locationText: "Remote (US)",
    workMode: "remote",
    salaryText: "$100k – $118k",
    postedHoursAgo: 80,
    intro: "Our routing service plans 20,000 truck trips a day.",
    locationQuote: remoteUS,
    label: "stretch",
    work: "target",
    summary: "A target role asking for two years of professional experience; you show none yet.",
    requirements: [
      req("experience", "not_met", "2+ years of professional software engineering experience", R.intern, {
        years: [2, 0],
      }),
      req("skill", "met", "TypeScript on the back end", R.api),
      req("skill", "met", "Relational databases such as PostgreSQL", R.api),
    ],
  }),
  stratusCloud: listing({
    n: 20,
    title: "Junior Cloud Engineer",
    companyName: "Stratus Field",
    locationText: "United States",
    workMode: "remote",
    postedHoursAgo: 52,
    intro: "Help run the infrastructure behind our weather data APIs.",
    locationQuote: remoteUS,
    label: "stretch",
    work: "related",
    summary: "Most must-haves can't be judged from your Resume.",
    requirements: [
      req("skill", "unknown", "Familiarity with Terraform or similar tools"),
      req("credential", "unknown", "AWS Cloud Practitioner certification preferred but not required", "", {
        nice: true,
      }),
      req("skill", "unknown", "Linux system administration basics"),
      req("skill", "met", "Scripting in any language", R.skills),
    ],
  }),
  ironleafBackend: listing({
    n: 21,
    title: "Backend Developer I",
    companyName: "Ironleaf Systems",
    locationText: "Remote (US)",
    workMode: "remote",
    salaryText: "$88k – $100k",
    postedHoursAgo: 120,
    intro: "Write the services behind our building-access control system.",
    locationQuote: remoteUS,
    label: "stretch",
    work: "target",
    summary: "One must-have, Go, isn't met.",
    requirements: [
      req("skill", "not_met", "Write production services in Go"),
      req("skill", "met", "Design REST APIs", R.api),
      req("skill", "met", "Write tests for the code you ship", R.tests),
    ],
  }),
  ohioValleyIt: listing({
    n: 22,
    title: "IT Specialist (Application Software)",
    companyName: "Ohio Valley Transit Authority",
    locationText: "Columbus, OH",
    workMode: "on_site",
    salaryText: "$61,111 – $79,443 / yr",
    postedHoursAgo: 75,
    intro: "Support the applications that run the region's bus network. This is an entry-level position.",
    contradictory: true,
    locationQuote: "On-site at our Columbus operations center.",
    label: "stretch",
    work: "related",
    summary:
      "A related role; the listing calls itself entry level but asks for a year of specialized experience.",
    requirements: [
      req("experience", "not_met", "One year of specialized experience at the next lower level", R.intern),
      req("eligibility", "unknown", "U.S. citizenship is required"),
      req("skill", "met", "Troubleshoot user account problems", R.helpDesk),
    ],
  }),

  // ---- Unlikely ----------------------------------------------------------
  lumenFreight: listing({
    n: 23,
    title: "Software Engineer II",
    companyName: "Lumen Freight",
    locationText: "Chicago, IL",
    workMode: "on_site",
    postedHoursAgo: 27 * 24,
    intro: "Run the platform that tracks every container we move.",
    locationQuote: "On-site in Chicago, Illinois.",
    label: "unlikely",
    work: "target",
    summary: "Two must-haves aren't met, and it asks for three years more experience than you show.",
    requirements: [
      req("experience", "not_met", "3+ years shipping production software", R.intern, { years: [3, 0] }),
      req("skill", "not_met", "Run services on Kubernetes"),
      req("skill", "met", "SQL and relational data modeling", R.skills),
    ],
  }),
  copperleafSenior: listing({
    n: 24,
    title: "Senior Frontend Engineer",
    companyName: "Copperleaf Studio",
    locationText: "Remote (US)",
    workMode: "remote",
    salaryText: "$150k – $175k",
    postedHoursAgo: 90,
    intro: "Lead frontend architecture across our storefront products.",
    locationQuote: remoteUS,
    label: "unlikely",
    work: "target",
    summary: "It asks for five years of experience and leading a team.",
    requirements: [
      req("experience", "not_met", "5+ years of professional frontend experience", R.intern, {
        years: [5, 0],
      }),
      req("experience", "not_met", "Experience leading other engineers"),
      req("skill", "met", "Expert React and TypeScript", R.dashboards),
    ],
  }),
  orchardScientist: listing({
    n: 25,
    title: "Data Scientist",
    companyName: "Orchard Analytics",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$130k – $150k",
    postedHoursAgo: 66,
    intro: "Build crop-yield forecasting models.",
    locationQuote: remoteUS,
    label: "unlikely",
    work: "unrelated",
    summary: "Different kind of work from your target titles.",
    requirements: [
      req("credential", "not_met", "PhD or MS in statistics or a related field"),
      req("skill", "partial", "Machine learning in Python", R.python),
    ],
  }),
  brightlineNurse: listing({
    n: 26,
    title: "Registered Nurse, Telehealth",
    companyName: "Brightline Health",
    locationText: "United States",
    workMode: "remote",
    salaryText: "$38 – $46 / hr",
    postedHoursAgo: 12,
    intro: "Provide virtual care to patients across the country.",
    locationQuote: remoteUS,
    label: "unlikely",
    work: "unrelated",
    summary: "Different kind of work from your target titles.",
    requirements: [
      req("credential", "not_met", "Active RN license in good standing"),
      req("experience", "not_met", "2+ years of clinical nursing experience", "", { years: [2, 0] }),
    ],
  }),

  // ---- Probably not for you (a location conflict with the Profile) --------
  graniteSystemsSeattle: listing({
    n: 27,
    title: "Software Engineer",
    companyName: "Granite Systems",
    locationText: "Seattle, WA",
    workMode: "on_site",
    salaryText: "$105k – $120k",
    postedHoursAgo: 40,
    intro: "Build tools for our hardware test labs.",
    location: "conflict",
    locationQuote: "Must work on-site in Seattle, five days a week.",
    label: "good",
    work: "target",
    summary: "A good fit on skills, but it requires working on-site in Seattle.",
    requirements: [
      req("skill", "met", "JavaScript or TypeScript", R.skills),
      req("skill", "partial", "Experience with hardware or lab tools", R.dashboards),
      req("credential", "met", "Degree in computer science", R.degree),
    ],
  }),
  saltmarshCanada: listing({
    n: 28,
    title: "Frontend Engineer",
    companyName: "Saltmarsh Games",
    locationText: "Remote (Canada)",
    workMode: "remote",
    postedHoursAgo: 14,
    intro: "Build the web launcher for our indie games.",
    location: "conflict",
    locationQuote: "Remote, but you must live in British Columbia, Canada.",
    label: "strong",
    work: "target",
    summary: "A strong fit on skills, but it's only open to people living in Canada.",
    requirements: [
      req("skill", "met", "React and modern CSS", R.css),
      req("skill", "met", "TypeScript", R.skills),
    ],
  }),
  ridgewayDenver: listing({
    n: 29,
    title: "Junior Developer",
    companyName: "Ridgeway Media",
    locationText: "Denver, CO",
    workMode: "on_site",
    salaryText: "$68k – $78k",
    postedHoursAgo: 100,
    intro: "Maintain the websites of our local news brands.",
    location: "conflict",
    locationQuote: "On-site in Denver, CO; relocation is not offered.",
    label: "good",
    work: "target",
    summary: "A good fit on skills, but it requires living in Denver.",
    requirements: [
      req("skill", "met", "HTML, CSS and JavaScript", R.skills),
      req("skill", "partial", "Experience with WordPress", R.dashboards),
      req("skill", "met", "Version control with Git", R.skills),
    ],
  }),
} satisfies Record<string, SampleListing>;

export type SampleListingKey = keyof typeof SAMPLE_JOB_LISTINGS;
