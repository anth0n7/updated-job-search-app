// PROTOTYPE sample data. Everything here is fictional and in memory.

export type Label = "Strong" | "Good" | "Stretch" | "Unlikely" | "Possible"
export type Verdict = "met" | "partial" | "not" | "unknown"
export type Stage = "Saved" | "Applied" | "Interviewing" | "Offer" | "Rejected" | "Withdrawn"

export type Requirement = {
  text: string
  kind: "skill" | "experience" | "credential" | "eligibility" | "location" | "soft"
  must: boolean
  verdict: Verdict
  jobQuote: string
  youQuote?: string
  fromProfile?: boolean
  unverified?: boolean
  note?: string
}

export type Job = {
  id: number
  title: string
  company: string
  location: string
  workMode: "Remote" | "Hybrid" | "On-site"
  salary?: string
  source: "Greenhouse" | "Lever" | "Ashby" | "SmartRecruiters" | "USAJobs" | "Remotive" | "RemoteOK"
  postedHoursAgo: number
  isNew: boolean
  searchIds: number[]
  label: Label | null
  role: "target" | "related"
  summary: string
  flags?: ("Check location" | "Check this" | "Scored before your Profile changed")[]
  requirements: Requirement[]
  fetched?: boolean // real fetched listing (demo can "Score this job")
  handAdded?: boolean // added by the User; private, shown only via Applications
}

export type NotForYou = { id: number; title: string; company: string; location: string; reason: string; quote: string; byFilter?: boolean }

export type SavedSearch = {
  id: number
  name: string
  keywords: string
  places: string
  workModes: string
  postedWithin: string
  newCount: number
  lastChecked: string
}

export type TimelineItem = { date: string; kind: "stage" | "note"; text: string }
export type Application = {
  id: number
  jobId: number
  stage: Stage
  updated: string
  resumeSent?: string
  timeline: TimelineItem[]
}

export const SAVED_SEARCHES: SavedSearch[] = [
  { id: 1, name: "Junior web dev, remote", keywords: "junior developer, frontend, full-stack", places: "Remote (US)", workModes: "Remote", postedWithin: "14 days", newCount: 4, lastChecked: "2 h ago" },
  { id: 2, name: "Columbus area", keywords: "software engineer, developer", places: "Columbus, OH · 50 mi", workModes: "Hybrid, On-site", postedWithin: "30 days", newCount: 1, lastChecked: "2 h ago" },
  { id: 3, name: "Government IT", keywords: "IT specialist, application software", places: "Ohio", workModes: "Any", postedWithin: "30 days", newCount: 0, lastChecked: "2 h ago" },
]

const r = (text: string, kind: Requirement["kind"], must: boolean, verdict: Verdict, jobQuote: string, youQuote?: string, extra: Partial<Requirement> = {}): Requirement =>
  ({ text, kind, must, verdict, jobQuote, youQuote, ...extra })

export const JOBS: Job[] = [
  {
    id: 1, title: "Junior Software Engineer", company: "Brightline Health", location: "United States", workMode: "Remote",
    salary: "$78k – $92k", source: "Greenhouse", postedHoursAgo: 2, isNew: true, searchIds: [1], label: "Strong", role: "target",
    summary: "Target role · 4 of 5 must-haves met, 1 partial",
    requirements: [
      r("TypeScript / JavaScript", "skill", true, "met", "Experience with TypeScript and modern JavaScript", "Built a budgeting app in TypeScript and React"),
      r("React", "skill", true, "met", "You've built UIs in React", "Skills: React, Node.js, PostgreSQL"),
      r("0–2 years professional experience", "experience", true, "met", "0–2 years of professional experience", "Software Developer Intern · Jun–Dec 2025", { note: "The listing accepts 0 years. Internships are listed separately from professional years." }),
      r("SQL in production", "skill", true, "partial", "Comfortable writing SQL against Postgres in production", "PostgreSQL (coursework)", { note: "Shown in coursework, not a production setting." }),
      r("Bachelor's in CS or related", "credential", true, "met", "BS in Computer Science or a related field", "B.S. Computer Science, Ohio State, 2025"),
      r("Clear written communication", "soft", false, "met", "Clear written communication", "Wrote the team's docs for the capstone project", { note: "Soft traits are shown but never count toward the label." }),
    ],
  },
  {
    id: 2, title: "Frontend Developer I", company: "Copperleaf", location: "Austin, TX", workMode: "Hybrid",
    salary: "$70k – $85k", source: "Lever", postedHoursAgo: 5, isNew: true, searchIds: [1], label: "Good", role: "target",
    summary: "Target role · 2 partial, location not in your Profile",
    requirements: [
      r("React", "skill", true, "met", "Strong React fundamentals", "Skills: React, Node.js, PostgreSQL"),
      r("CSS and accessibility", "skill", true, "partial", "Deep knowledge of CSS and WCAG", "Responsive layouts and accessible forms", { fromProfile: true }),
      r("Unit testing", "skill", true, "partial", "Write unit tests with Jest or Vitest", "Added Vitest tests to the budgeting app"),
      r("Hybrid in Austin", "location", true, "unknown", "Hybrid, two days a week in our Austin office", "Acceptable places: Remote (US), Columbus, OH", { note: "Austin isn't in your acceptable places. Shown, not hidden." }),
    ],
  },
  {
    id: 3, title: "Associate Full-Stack Engineer", company: "Northwind Labs", location: "Worldwide", workMode: "Remote",
    source: "Remotive", postedHoursAgo: 20, isNew: true, searchIds: [1], label: "Good", role: "target",
    summary: "Target role · 1 requirement couldn't be verified",
    requirements: [
      r("Node.js APIs", "skill", true, "met", "Node.js and Express APIs", "Express REST API for the budgeting app"),
      r("Cloud (AWS or GCP)", "skill", true, "unknown", "Some exposure to AWS or GCP", "Deployed to AWS Lambda", { unverified: true, note: "This quote wasn't found in your Resume after a retry, so it's treated as unknown. It never hides a job." }),
      r("1+ year building web apps", "experience", true, "partial", "1+ years building web applications", "Internship · 6 months", { note: "Up to a year short counts as partial." }),
    ],
  },
  {
    id: 4, title: "Software Engineer, New Grad", company: "Halcyon Data", location: "New York, NY", workMode: "Hybrid",
    salary: "$110k – $125k", source: "Ashby", postedHoursAgo: 30, isNew: true, searchIds: [1], label: "Stretch", role: "target", flags: ["Check location"],
    summary: "1 must-have not met · location unclear",
    requirements: [
      r("Python", "skill", true, "not", "Proficient in Python"),
      r("CS fundamentals", "skill", true, "met", "Strong data structures and algorithms", "B.S. Computer Science"),
      r("Location", "location", true, "unknown", "Based in NYC; remote considered for exceptional candidates", "Remote (US)", { note: "The listing is ambiguous about remote work." }),
    ],
  },
  {
    id: 5, title: "React Developer (Contract)", company: "Pinecrest Media", location: "United States", workMode: "Remote",
    salary: "$45 – $55 / hr", source: "RemoteOK", postedHoursAgo: 60, isNew: false, searchIds: [1], label: "Stretch", role: "related",
    summary: "Related role · more partial than met",
    requirements: [
      r("React Native", "skill", true, "partial", "React Native for iOS and Android", "React (web only)"),
      r("Redux", "skill", true, "partial", "Redux Toolkit", "State managed with React context"),
      r("Figma", "skill", false, "met", "Work from Figma files", "Figma (class project)"),
    ],
  },
  {
    id: 6, title: "IT Specialist (Application Software)", company: "U.S. Department of Example", location: "Columbus, OH", workMode: "On-site",
    salary: "$61,111 – $79,443 / yr", source: "USAJobs", postedHoursAgo: 80, isNew: true, searchIds: [2, 3], label: "Stretch", role: "related", flags: ["Check this"],
    summary: "Related role · the listing contradicts itself on grade",
    requirements: [
      r("Specialized experience", "experience", true, "not", "One year of specialized experience equivalent to GS-9", "Internship · 6 months"),
      r("U.S. citizenship", "eligibility", true, "unknown", "U.S. citizenship is required", undefined, { note: "Eligibility isn't part of Phase 1 Profiles, so it's always unknown." }),
    ],
  },
  {
    id: 7, title: "Software Engineer II", company: "Lumen Freight", location: "Chicago, IL", workMode: "On-site",
    source: "SmartRecruiters", postedHoursAgo: 110, isNew: false, searchIds: [], label: "Unlikely", role: "target",
    summary: "2 must-haves not met · 3 years short",
    requirements: [
      r("3+ years professional experience", "experience", true, "not", "3+ years shipping production software", "1.0 professional years"),
      r("Kubernetes", "skill", true, "not", "Run services on Kubernetes"),
    ],
  },
  {
    id: 8, title: "Web Developer", company: "Tidewater Credit Union", location: "United States", workMode: "Remote",
    source: "Greenhouse", postedHoursAgo: 0.3, isNew: true, searchIds: [1], label: null, role: "target", fetched: true,
    summary: "Not scored yet", requirements: [],
  },
  {
    id: 9, title: "Junior Data Engineer", company: "Orchard Analytics", location: "United States", workMode: "Remote",
    salary: "$80k – $95k", source: "Lever", postedHoursAgo: 140, isNew: false, searchIds: [], label: "Good", role: "related", flags: ["Scored before your Profile changed"],
    summary: "Related role · all must-haves met or partial",
    requirements: [
      r("SQL", "skill", true, "met", "Strong SQL", "Skills: PostgreSQL"),
      r("Python for ETL", "skill", true, "partial", "Python for ETL pipelines", "Python (one course)", { fromProfile: true }),
    ],
  },
]

JOBS.push(
  {
    id: 12, title: "Developer Apprentice", company: "Maple Street Co-op", location: "Columbus, OH", workMode: "Hybrid",
    source: "Greenhouse", postedHoursAgo: 260, isNew: false, searchIds: [], label: "Good", role: "target", handAdded: true,
    summary: "Added by hand · target role", requirements: [
      r("Some programming experience", "experience", true, "met", "Some programming experience, any language", "Built a budgeting app in TypeScript and React"),
      r("Lives near Columbus", "location", true, "met", "Must be able to come in 3 days a week", "Home: Columbus, OH"),
    ],
  },
  {
    id: 13, title: "QA Analyst", company: "Riverbend Insurance", location: "United States", workMode: "Remote",
    source: "Greenhouse", postedHoursAgo: 700, isNew: false, searchIds: [], label: "Stretch", role: "related", handAdded: true,
    summary: "Added by hand · related role", requirements: [
      r("Test automation", "skill", true, "partial", "Automate tests with Selenium or Playwright", "Added Vitest tests to the budgeting app"),
    ],
  },
)

export const NOT_FOR_YOU: NotForYou[] = [
  { id: 10, title: "Software Engineer", company: "Granite Systems", location: "Seattle, WA", reason: "Location conflict", quote: "Must work on-site in Seattle, five days a week." },
  { id: 11, title: "Senior Frontend Engineer", company: "Copperleaf", location: "Remote", reason: "Senior title", quote: "Senior Frontend Engineer", byFilter: true },
]

export const STAGES: Stage[] = ["Saved", "Applied", "Interviewing", "Offer", "Rejected", "Withdrawn"]

export const APPLICATIONS: Application[] = [
  { id: 1, jobId: 2, stage: "Saved", updated: "Today", timeline: [{ date: "Today", kind: "stage", text: "Saved" }] },
  { id: 2, jobId: 1, stage: "Applied", updated: "3 days ago", resumeSent: "Resume_2026.pdf", timeline: [
    { date: "Nov 25", kind: "stage", text: "Applied" }, { date: "Nov 24", kind: "note", text: "Referral from Jamie. Mention the budgeting app." }, { date: "Nov 24", kind: "stage", text: "Saved" }] },
  { id: 3, jobId: 12, stage: "Interviewing", updated: "Yesterday", timeline: [
    { date: "Nov 27", kind: "stage", text: "Interviewing" }, { date: "Nov 27", kind: "note", text: "Phone screen Tuesday 10am with Priya." }, { date: "Nov 18", kind: "stage", text: "Applied" }] },
  { id: 4, jobId: 9, stage: "Offer", updated: "Nov 20", resumeSent: "Resume_2026.pdf", timeline: [
    { date: "Nov 20", kind: "stage", text: "Offer" }, { date: "Nov 12", kind: "stage", text: "Interviewing" }, { date: "Nov 3", kind: "stage", text: "Applied" }] },
  { id: 5, jobId: 13, stage: "Rejected", updated: "Nov 14", timeline: [
    { date: "Nov 14", kind: "stage", text: "Rejected" }, { date: "Oct 30", kind: "stage", text: "Applied" }] },
  { id: 6, jobId: 5, stage: "Withdrawn", updated: "Nov 10", timeline: [
    { date: "Nov 10", kind: "stage", text: "Withdrawn" }, { date: "Nov 10", kind: "note", text: "Contract only. Not for me." }, { date: "Nov 6", kind: "stage", text: "Applied" }] },
]

export const RESUMES = [
  { id: 1, name: "Resume_2026.pdf", uploaded: "Nov 2", primary: true, usedForProfile: "Nov 2" },
  { id: 2, name: "Resume_frontend_focus.docx", uploaded: "Nov 26", primary: false, usedForProfile: null as string | null },
]

export const RESUME_UPDATES = [
  { kind: "Add skill", text: "Vitest", quote: "Added Vitest tests to the budgeting app" },
  { kind: "Add skill", text: "Tailwind CSS", quote: "Styled with Tailwind CSS" },
  { kind: "Change", text: "Software Developer Intern · end date Dec 2025 → Jan 2026", quote: "June 2025 – January 2026" },
  { kind: "Add project", text: "Portfolio site", quote: "Personal portfolio site built with Astro" },
]

export function posted(h: number) {
  if (h < 1) return `${Math.round(h * 60)}m ago`
  if (h < 24) return `${Math.round(h)}h ago`
  return `${Math.round(h / 24)}d ago`
}
