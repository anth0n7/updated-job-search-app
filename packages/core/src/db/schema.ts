import { sql, type SQL } from "drizzle-orm";
import {
  bigint,
  boolean,
  check,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import {
  accountKinds,
  boardProviders,
  matchLabels,
  providers,
  remoteProviders,
  resumeParseStatuses,
  stages,
  workModes,
  type Checklist,
  type MatchLabel,
  type ResumeParse,
} from "@ardua/shared";
import { normalizedCompanyName } from "../company-name.ts";
import { listingWords } from "../listing-words.ts";
import type { Place } from "../locations/place-names.ts";

const timestamptz = (name: string) => timestamp(name, { withTimezone: true });

// ---------------------------------------------------------------------------
// Accounts
// ---------------------------------------------------------------------------

export const accountKind = pgEnum("account_kind", accountKinds);

// users and sessions follow Better Auth's core schema (with usePlural), so its
// Drizzle adapter plugs straight onto them. isAnonymous belongs to Better Auth's
// anonymous plugin; kind and expiresAt are ours.
export const users = pgTable("users", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  email: text("email").notNull().unique(),
  emailVerified: boolean("email_verified").notNull().default(false),
  image: text("image"),
  isAnonymous: boolean("is_anonymous").notNull().default(false),
  kind: accountKind("kind").notNull().default("real"),
  // When a Demo Account expires. Always null for real Users.
  expiresAt: timestamptz("expires_at"),
  // A disabled account can't sign in and has no sessions (`npm run accounts -- disable`).
  disabled: boolean("disabled").notNull().default(false),
  // How much AI the account may use each month, in millionths of a dollar: $1 for a User,
  // $3 for the owner.
  monthlyAiLimitMicroUsd: integer("monthly_ai_limit_micro_usd").notNull().default(1_000_000),
  isOwner: boolean("is_owner").notNull().default(false),
  // Companies looked up since companyLookupsSince, to add as Watched Companies. Each fetches whole
  // boards, so a User may look up only so many an hour.
  companyLookups: integer("company_lookups").notNull().default(0),
  companyLookupsSince: timestamptz("company_lookups_since"),
  // The Jobs feed's New tab: when the account last looked at the feed, and what the current visit
  // counts as new, which is when the visit before it ended. Both null until the first look.
  feedSeenAt: timestamptz("feed_seen_at"),
  feedNewSince: timestamptz("feed_new_since"),
  createdAt: timestamptz("created_at").notNull(),
  updatedAt: timestamptz("updated_at").notNull(),
});

// Who may create a real account: Google sign-in checks this list only when an account is
// first made. Emails are stored lowercase. Edited with `npm run accounts`.
export const invites = pgTable("invites", {
  email: text("email").primaryKey(),
  createdAt: timestamptz("created_at").notNull(),
  // When the invite made an account; null until then.
  usedAt: timestamptz("used_at"),
});

export const sessions = pgTable(
  "sessions",
  {
    id: text("id").primaryKey(),
    token: text("token").notNull().unique(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    expiresAt: timestamptz("expires_at").notNull(),
    ipAddress: text("ip_address"),
    userAgent: text("user_agent"),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [index("sessions_user_id_idx").on(t.userId)],
);

// Better Auth's sign-in links (Google, from the sign-in ticket) and one-time values.
export const accounts = pgTable(
  "accounts",
  {
    id: text("id").primaryKey(),
    accountId: text("account_id").notNull(),
    providerId: text("provider_id").notNull(),
    userId: text("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    accessToken: text("access_token"),
    refreshToken: text("refresh_token"),
    idToken: text("id_token"),
    accessTokenExpiresAt: timestamptz("access_token_expires_at"),
    refreshTokenExpiresAt: timestamptz("refresh_token_expires_at"),
    scope: text("scope"),
    password: text("password"),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [index("accounts_user_id_idx").on(t.userId)],
);

export const verifications = pgTable(
  "verifications",
  {
    id: text("id").primaryKey(),
    identifier: text("identifier").notNull(),
    value: text("value").notNull(),
    expiresAt: timestamptz("expires_at").notNull(),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [index("verifications_identifier_idx").on(t.identifier)],
);

const ownedBy = () =>
  text("user_id")
    .notNull()
    .references(() => users.id, { onDelete: "cascade" });

// ---------------------------------------------------------------------------
// Profile
// ---------------------------------------------------------------------------

export const profiles = pgTable("profiles", {
  userId: text("user_id")
    .primaryKey()
    .references(() => users.id, { onDelete: "cascade" }),
  homeCity: text("home_city").notNull(),
  homeState: text("home_state").notNull(),
  level: text("level").notNull(),
  relatedRolesAllowed: boolean("related_roles_allowed").notNull().default(false),
  targetTitles: text("target_titles").array().notNull(),
  workModes: text("work_modes").array().notNull(),
  // The default covers rows the previous deploy writes while this column's migration goes live.
  employmentTypes: text("employment_types").array().notNull().default(["full_time"]),
  // Replaced by employment_types and no longer read or written; a later migration drops it
  // (add before remove, docs/deploy.md).
  oldJobTypes: text("job_types").array(),
  acceptablePlaces: text("acceptable_places").array().notNull(),
  updatedAt: timestamptz("updated_at").notNull(),
});

// Each Profile fact keeps the quote that supports it and the Resume it came from.
const factColumns = () => ({
  id: uuid("id").primaryKey().defaultRandom(),
  userId: ownedBy(),
  quote: text("quote"),
  resumeId: uuid("resume_id").references(() => resumes.id, { onDelete: "set null" }),
});

export const skills = pgTable("skills", {
  ...factColumns(),
  name: text("name").notNull(),
});

export const experienceEntries = pgTable("experience_entries", {
  ...factColumns(),
  title: text("title").notNull(),
  organization: text("organization").notNull(),
  field: text("field").notNull(),
  // professional, internship, volunteer, or project (experienceKinds); only professional
  // entries count as years. Dates are "YYYY-MM", or "YYYY" when only the year is known.
  entryKind: text("entry_kind").notNull(),
  startDate: text("start_date").notNull(),
  endDate: text("end_date"),
  partTime: boolean("part_time").notNull().default(false),
});

export const educationEntries = pgTable("education_entries", {
  ...factColumns(),
  school: text("school").notNull(),
  credential: text("credential").notNull(),
  field: text("field"),
  endDate: text("end_date"),
});

export const certifications = pgTable("certifications", {
  ...factColumns(),
  name: text("name").notNull(),
  issuer: text("issuer"),
  // "YYYY-MM" or "YYYY"; null when not given.
  earnedDate: text("earned_date"),
});

export const projects = pgTable("projects", {
  ...factColumns(),
  name: text("name").notNull(),
  description: text("description").notNull(),
});

// ---------------------------------------------------------------------------
// Resumes
// ---------------------------------------------------------------------------

export const resumeParseStatus = pgEnum("resume_parse_status", resumeParseStatuses);

export const resumes = pgTable(
  "resumes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: ownedBy(),
    fileName: text("file_name").notNull(),
    fileType: text("file_type").notNull(),
    sizeBytes: integer("size_bytes").notNull(),
    // Where the file lives in Blob storage; null for seeded and pasted Resumes.
    blobPath: text("blob_path"),
    extractedText: text("extracted_text").notNull(),
    redactedText: text("redacted_text").notNull(),
    // What the AI read from it, and whether it has: kept so it's never read twice.
    parseStatus: resumeParseStatus("parse_status").notNull().default("not_parsed"),
    parse: jsonb("parse").$type<ResumeParse>(),
    isPrimary: boolean("is_primary").notNull().default(false),
    profileUpdatedAt: timestamptz("profile_updated_at"),
    createdAt: timestamptz("created_at").notNull(),
  },
  (t) => [
    uniqueIndex("resumes_one_primary_per_user")
      .on(t.userId)
      .where(sql`${t.isPrimary}`),
    index("resumes_user_id_idx").on(t.userId),
  ],
);

// Files in Blob storage with nothing left pointing at them. Each stays here until it's deleted: the
// hourly job tries again. No link to an account, so deleting one leaves its files queued.
export const fileDeletions = pgTable("file_deletions", {
  path: text("path").primaryKey(),
  queuedAt: timestamptz("queued_at").notNull(),
});

// ---------------------------------------------------------------------------
// Jobs
// ---------------------------------------------------------------------------

export const jobListingKind = pgEnum("job_listing_kind", ["fetched", "hand_added", "sample"]);
export const workMode = pgEnum("work_mode", workModes);

export const jobListings = pgTable(
  "job_listings",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    kind: jobListingKind("kind").notNull().default("fetched"),
    // Set exactly when the Job Listing was added by hand (see the check below).
    ownerUserId: text("owner_user_id").references(() => users.id, { onDelete: "cascade" }),
    title: text("title").notNull(),
    companyName: text("company_name").notNull(),
    // Kept by the database. Two Job Listings with the same one are from the same company.
    normalizedCompanyName: text("normalized_company_name")
      .notNull()
      .generatedAlwaysAs((): SQL => normalizedCompanyName(jobListings.companyName)),
    // Used for the Logo.dev logo; null when unknown (the card shows a letter tile).
    companyDomain: text("company_domain"),
    locationText: text("location_text"),
    // The places the location parser read in a fetched Job Listing; empty when it names none. Null
    // for the other kinds, which aren't parsed.
    places: jsonb("places").$type<Place[]>(),
    workMode: workMode("work_mode"),
    // Display only, exactly as the listing states it.
    salaryText: text("salary_text"),
    description: text("description"),
    // Kept by the database, so a fetch can tell whether a description changed without reading it.
    descriptionHash: text("description_hash").generatedAlwaysAs(
      (): SQL => sql`md5(${jobListings.description})`,
    ),
    postedAt: timestamptz("posted_at").notNull().defaultNow(),
    // When every place it was found had dropped it; null while it's open.
    closedAt: timestamptz("closed_at"),
    // When its title, location or description last changed; null if never.
    wordingChangedAt: timestamptz("wording_changed_at"),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [
    check(
      "job_listings_owner_exactly_when_hand_added",
      sql`(${t.kind} = 'hand_added') = (${t.ownerUserId} IS NOT NULL)`,
    ),
    index("job_listings_owner_user_id_idx").on(t.ownerUserId),
    // For keyword searches (saysWords). Each new Job Listing goes straight into the index, not onto
    // the waiting list that slows searches down until Postgres next tidies up.
    index("job_listings_words_idx")
      .using("gin", listingWords(t.title, t.companyName, t.description))
      .with({ fastupdate: false }),
  ],
);

// A company board fetched on a schedule, shared by every User. Companies are never deleted, only made
// inactive, so the seed list (watched-companies.ts) doesn't bring a removed one back.
export const watchedCompanies = pgTable(
  "watched_companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    provider: text("provider", { enum: boardProviders }).notNull(),
    // The company's name in its provider's addresses: boards.greenhouse.io/<board>.
    board: text("board").notNull(),
    companyName: text("company_name").notNull(),
    companyDomain: text("company_domain"),
    status: text("status", { enum: ["active", "inactive"] })
      .notNull()
      .default("active"),
    // The User who added it, and when they did, or last brought it back. Both null in the seed list.
    addedByUserId: text("added_by_user_id").references(() => users.id, { onDelete: "set null" }),
    addedAt: timestamptz("added_at"),
    // The last fetch that worked, and its ETag, sent next time to ask "has anything changed?".
    lastFetchedAt: timestamptz("last_fetched_at"),
    etag: text("etag"),
    // Since when every fetch has found no Job Listings, or no board.
    emptySince: timestamptz("empty_since"),
    notFoundSince: timestamptz("not_found_since"),
    // Its last fetch had more Job Listings than the app keeps from one board.
    cutOff: boolean("cut_off").notNull().default(false),
    createdAt: timestamptz("created_at").notNull().defaultNow(),
  },
  (t) => [unique("watched_companies_provider_board_unique").on(t.provider, t.board)],
);

// The Job Sources that each list many companies' remote Job Listings (Remotive and RemoteOK).
export const remoteSources = pgTable("remote_sources", {
  provider: text("provider", { enum: remoteProviders }).primaryKey(),
  // The last fetch that worked.
  lastFetchedAt: timestamptz("last_fetched_at"),
  // When someone opening a Job Listing last had it fetched again, between the scheduled fetches.
  recheckedAt: timestamptz("rechecked_at"),
});

// One row per place a fetched Job Listing was found. It's open while any of them is.
export const jobListingSources = pgTable(
  "job_listing_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    jobListingId: uuid("job_listing_id")
      .notNull()
      .references(() => jobListings.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: providers }).notNull(),
    board: text("board").notNull(),
    // The provider's own id for it, and its page there.
    externalId: text("external_id").notNull(),
    url: text("url").notNull(),
    firstSeenAt: timestamptz("first_seen_at").notNull(),
    lastSeenAt: timestamptz("last_seen_at").notNull(),
    // Successful fetches in a row it has been missing from.
    misses: integer("misses").notNull().default(0),
    closedAt: timestamptz("closed_at"),
    // When the source itself says it will close; null when it doesn't say.
    closesAt: timestamptz("closes_at"),
  },
  (t) => [
    unique("job_listing_sources_external_id_unique").on(t.provider, t.board, t.externalId),
    index("job_listing_sources_job_listing_id_idx").on(t.jobListingId),
  ],
);

// The queries asked of USAJobs (fetching/usajobs-queries.ts), so each gets its turn. Not tied to the
// accounts whose Saved Searches ask them; one no longer asked is deleted by the next fetch run.
export const usaJobsQueries = pgTable("usajobs_queries", {
  key: text("key").primaryKey(),
  lastAskedAt: timestamptz("last_asked_at").notNull(),
  // It found more than the newest ones fetched.
  newestOnly: boolean("newest_only").notNull(),
});

// Fetch run records, kept 30 days. No personal data: How it works shows them to anyone.
export const fetchRuns = pgTable("fetch_runs", {
  id: uuid("id").primaryKey().defaultRandom(),
  startedAt: timestamptz("started_at").notNull(),
  // Null while it runs, and for good if it crashed.
  finishedAt: timestamptz("finished_at"),
  // Why the run failed; null when it didn't.
  failure: text("failure"),
  // The GitHub Actions run it was.
  runUrl: text("run_url"),
});

export const fetchRunSources = pgTable(
  "fetch_run_sources",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    fetchRunId: uuid("fetch_run_id")
      .notNull()
      .references(() => fetchRuns.id, { onDelete: "cascade" }),
    provider: text("provider", { enum: providers }).notNull(),
    board: text("board").notNull(),
    outcome: text("outcome", { enum: ["fetched", "not_modified", "failed"] }).notNull(),
    // Job Listings kept (US or remote), and of those how many were new, edited, or closed.
    found: integer("found").notNull().default(0),
    new: integer("new").notNull().default(0),
    changed: integer("changed").notNull().default(0),
    closed: integer("closed").notNull().default(0),
    error: text("error"),
  },
  (t) => [index("fetch_run_sources_fetch_run_id_idx").on(t.fetchRunId)],
);

// A full description a User pasted for a Job Listing that came without one. Job Listings are
// shared, so the pasted text stays with the account that pasted it.
export const pastedDescriptions = pgTable(
  "pasted_descriptions",
  {
    userId: ownedBy(),
    jobListingId: uuid("job_listing_id")
      .notNull()
      .references(() => jobListings.id, { onDelete: "cascade" }),
    description: text("description").notNull(),
    pastedAt: timestamptz("pasted_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobListingId] })],
);

// Job Listings an account has hidden. Any Match stays.
export const hiddenJobListings = pgTable(
  "hidden_job_listings",
  {
    userId: ownedBy(),
    jobListingId: uuid("job_listing_id")
      .notNull()
      .references(() => jobListings.id, { onDelete: "cascade" }),
    hiddenAt: timestamptz("hidden_at").notNull(),
  },
  (t) => [primaryKey({ columns: [t.userId, t.jobListingId] })],
);

// Companies an account has hidden: all their Job Listings, whenever they arrive.
export const hiddenCompanies = pgTable(
  "hidden_companies",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: ownedBy(),
    // As the hidden Job Listing spelled it.
    companyName: text("company_name").notNull(),
    normalizedCompanyName: text("normalized_company_name")
      .notNull()
      .generatedAlwaysAs((): SQL => normalizedCompanyName(hiddenCompanies.companyName)),
    hiddenAt: timestamptz("hidden_at").notNull(),
  },
  (t) => [unique("hidden_companies_user_company_unique").on(t.userId, t.normalizedCompanyName)],
);

export const savedSearches = pgTable(
  "saved_searches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: ownedBy(),
    name: text("name").notNull(),
    keywords: text("keywords").notNull(),
    places: text("places").array().notNull(),
    workModes: text("work_modes").array().notNull(),
    // Null for any time.
    postedWithinDays: integer("posted_within_days"),
    lastViewedAt: timestamptz("last_viewed_at"),
    createdAt: timestamptz("created_at").notNull(),
  },
  (t) => [index("saved_searches_user_id_idx").on(t.userId)],
);

// ---------------------------------------------------------------------------
// Matches
// ---------------------------------------------------------------------------

export const matchLabel = pgEnum("match_label", matchLabels);

export const matches = pgTable(
  "matches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: ownedBy(),
    jobListingId: uuid("job_listing_id")
      .notNull()
      .references(() => jobListings.id, { onDelete: "cascade" }),
    label: matchLabel("label").notNull(),
    isLoose: boolean("is_loose").notNull().default(false),
    // The Resume it was judged from. Null for a Loose Match, once that Resume is deleted
    // (fromDeletedResume), and for a Match older than this column.
    resumeId: uuid("resume_id").references(() => resumes.id, { onDelete: "set null" }),
    fromDeletedResume: boolean("from_deleted_resume").notNull().default(false),
    // Something it was judged from has changed, so it's to be scored again (markForRescoring).
    needsRescoring: boolean("needs_rescoring").notNull().default(false),
    // Sort columns, derived from the checklist when the Match is written.
    isTargetRole: boolean("is_target_role").notNull(),
    missedMustHaves: integer("missed_must_haves").notNull(),
    // Probably not for you: the checklist found a conflict with the Profile.
    hasConflict: boolean("has_conflict").notNull(),
    checklistVersion: integer("checklist_version").notNull(),
    checklist: jsonb("checklist").$type<Checklist>().notNull(),
    scoredBeforeProfileChange: boolean("scored_before_profile_change").notNull().default(false),
    scoredAt: timestamptz("scored_at").notNull(),
    // When the User's Match for this Job Listing was first made. Scoring it again leaves this alone, so
    // a rescore doesn't make the Job Listing New again.
    // saveMatch sets it; the default only covers code that predates the column.
    firstScoredAt: timestamptz("first_scored_at").notNull().defaultNow(),
  },
  (t) => [unique("matches_user_job_listing_unique").on(t.userId, t.jobListingId)],
);

// ---------------------------------------------------------------------------
// Applications
// ---------------------------------------------------------------------------

export const stage = pgEnum("stage", stages);

// What an Application past Saved keeps of its Job Listing and its Match (frozen-applications.ts).
export interface FrozenJobListing {
  title: string;
  companyName: string;
  locationText: string | null;
  workMode: (typeof workModes)[number] | null;
  salaryText: string | null;
  description: string | null;
  descriptionPasted: boolean;
  // The original's page, when the Job Listing was fetched.
  url: string | null;
}
export interface FrozenMatch {
  label: MatchLabel;
  isLoose: boolean;
  hasConflict: boolean;
  scoredBeforeProfileChange: boolean;
  fromDeletedResume: boolean;
  checklist: Checklist;
}

export const applications = pgTable(
  "applications",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: ownedBy(),
    // A Job Listing with an Application is never deleted. "no action" (not
    // "restrict") checks at the end of the statement, so deleting an account can
    // still cascade to both its Applications and its hand-added Job Listings.
    jobListingId: uuid("job_listing_id")
      .notNull()
      .references(() => jobListings.id, { onDelete: "no action" }),
    stage: stage("stage").notNull(),
    resumeSentId: uuid("resume_sent_id").references(() => resumes.id, { onDelete: "set null" }),
    // When the copies were taken. Null while it's Saved, unless they're set aside (frozen-applications.ts).
    frozenAt: timestamptz("frozen_at"),
    frozenJobListing: jsonb("frozen_job_listing").$type<FrozenJobListing>(),
    // Null until there's a first Match to keep.
    frozenMatch: jsonb("frozen_match").$type<FrozenMatch>(),
    createdAt: timestamptz("created_at").notNull(),
    updatedAt: timestamptz("updated_at").notNull(),
  },
  (t) => [unique("applications_user_job_listing_unique").on(t.userId, t.jobListingId)],
);

export const stageChanges = pgTable(
  "stage_changes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    stage: stage("stage").notNull(),
    changedAt: timestamptz("changed_at").notNull(),
    // Recording order: breaks ties between Stage changes dated the same moment, so the
    // later-recorded one is the current Stage.
    seq: bigint("seq", { mode: "number" }).generatedAlwaysAsIdentity().notNull(),
  },
  (t) => [index("stage_changes_application_id_idx").on(t.applicationId)],
);

export const applicationNotes = pgTable(
  "application_notes",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    applicationId: uuid("application_id")
      .notNull()
      .references(() => applications.id, { onDelete: "cascade" }),
    body: text("body").notNull(),
    notedAt: timestamptz("noted_at").notNull(),
  },
  (t) => [index("application_notes_application_id_idx").on(t.applicationId)],
);

// ---------------------------------------------------------------------------
// AI usage and demo limits
// ---------------------------------------------------------------------------

// match_retry: asking again for quotes that weren't found, within one Match. It's its own purpose
// so it never counts as another of a Demo Account's live Matches.
export const aiPurpose = pgEnum("ai_purpose", ["match", "demo_live_match", "resume_parse", "match_retry"]);
// reserved → settled (the call finished, and its Match is saved) or released (it never ran).
export const aiUsageStatus = pgEnum("ai_usage_status", ["reserved", "settled", "released"]);

// The AI usage ledger: one row per AI call, written by the AI gateway. Rows outlive the
// account (user_id is nulled) so monthly app-wide totals stay right after deletions.
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    at: timestamptz("at").notNull(),
    userId: text("user_id").references(() => users.id, { onDelete: "set null" }),
    accountKind: accountKind("account_kind").notNull(),
    purpose: aiPurpose("purpose").notNull(),
    jobListingId: uuid("job_listing_id").references(() => jobListings.id, { onDelete: "set null" }),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens"),
    cachedInputTokens: integer("cached_input_tokens"),
    outputTokens: integer("output_tokens"),
    isBatch: boolean("is_batch").notNull().default(false),
    // Scored right away, ahead of time: limited per User per day.
    isRightAway: boolean("is_right_away").notNull().default(false),
    // Costs in millionths of a US dollar.
    reservedCostMicroUsd: integer("reserved_cost_micro_usd").notNull(),
    actualCostMicroUsd: integer("actual_cost_micro_usd"),
    status: aiUsageStatus("status").notNull(),
    // Anthropic's request or batch id.
    anthropicId: text("anthropic_id"),
  },
  (t) => [index("ai_usage_user_id_idx").on(t.userId), index("ai_usage_at_idx").on(t.at)],
);

// A batch of Match questions sent to Anthropic for one User, until its answers are collected.
export const matchBatches = pgTable("match_batches", {
  id: uuid("id").primaryKey().defaultRandom(),
  userId: ownedBy(),
  // Anthropic's id for it; null until it's sent.
  anthropicId: text("anthropic_id"),
  sentAt: timestamptz("sent_at").notNull(),
  // When its newest were scored right away instead, for taking too long.
  fellBackAt: timestamptz("fell_back_at"),
  // When its answers were collected.
  collectedAt: timestamptz("collected_at"),
});

// pending → scored (its Match is saved, unless there was already a newer one), failed (no usable
// answer), or asked_again (it expired, or what it was judged from has changed: the queue has it again).
export const matchBatchItemStatuses = ["pending", "scored", "failed", "asked_again"] as const;

// One Job Listing in a batch. Its id is what Anthropic's answer names it by.
export const matchBatchItems = pgTable(
  "match_batch_items",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    batchId: uuid("batch_id")
      .notNull()
      .references(() => matchBatches.id, { onDelete: "cascade" }),
    userId: ownedBy(),
    jobListingId: uuid("job_listing_id")
      .notNull()
      .references(() => jobListings.id, { onDelete: "cascade" }),
    // Its cost in the AI usage ledger.
    usageId: uuid("usage_id")
      .notNull()
      .references(() => aiUsage.id, { onDelete: "cascade" }),
    // A hash of the question, to tell whether the same one would be asked now.
    questionHash: text("question_hash").notNull(),
    status: text("status", { enum: matchBatchItemStatuses }).notNull().default("pending"),
    at: timestamptz("at").notNull(),
  },
  (t) => [
    index("match_batch_items_batch_id_idx").on(t.batchId),
    // A User's Job Listing is in one batch at a time.
    uniqueIndex("match_batch_items_pending_unique")
      .on(t.userId, t.jobListingId)
      .where(sql`${t.status} = 'pending'`),
  ],
);

export const demoIpUse = pgEnum("demo_ip_use", ["demo_creation", "live_match"]);

// One row per Demo Account created or live Match run, keyed by a keyed hash of the client address (never
// the address itself). Counts the per-address limit; the hourly job deletes rows after 48 hours.
export const demoIpCounts = pgTable(
  "demo_ip_counts",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    ipHash: text("ip_hash").notNull(),
    use: demoIpUse("use").notNull().default("demo_creation"),
    at: timestamptz("at").notNull(),
  },
  (t) => [index("demo_ip_counts_ip_hash_at_idx").on(t.ipHash, t.at)],
);
