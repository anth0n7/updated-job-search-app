import { z } from "zod";
import { workModes } from "./job-listings.ts";

// Only professional entries count as years; internships are totalled separately.
export const experienceKinds = ["professional", "internship", "volunteer", "project"] as const;
export type ExperienceKind = (typeof experienceKinds)[number];

export const levels = ["entry", "mid", "senior", "lead"] as const;
export type Level = (typeof levels)[number];

export const employmentTypes = ["full_time", "part_time", "contract", "internship"] as const;
export type EmploymentType = (typeof employmentTypes)[number];

// Home is a US city and state: the app keeps only US and remote Job Listings.
export const usStates = [
  "AL", "AK", "AZ", "AR", "CA", "CO", "CT", "DE", "DC", "FL", "GA", "HI", "ID", "IL", "IN", "IA",
  "KS", "KY", "LA", "ME", "MD", "MA", "MI", "MN", "MS", "MO", "MT", "NE", "NV", "NH", "NJ", "NM",
  "NY", "NC", "ND", "OH", "OK", "OR", "PA", "RI", "SC", "SD", "TN", "TX", "UT", "VT", "VA", "WA",
  "WV", "WI", "WY",
] as const; // prettier-ignore

// Text length caps, checked by the server on every edit (the UI only mirrors them).
export const PROFILE_TEXT_LIMITS = {
  short: 100,
  name: 200,
  description: 2_000,
} as const;

// How many of each Profile list an account may have, checked by the server on every edit.
export const PROFILE_ENTRY_LIMITS = {
  targetTitles: 10,
  acceptablePlaces: 20,
  experience: 30,
  education: 10,
  certifications: 20,
  skills: 100,
  projects: 20,
} as const;

const nonEmpty = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

// The earliest year a date may have; the latest is next year, worked out when the date is checked.
export const EARLIEST_PROFILE_YEAR = 1950;

// "YYYY-MM", or "YYYY" when only the year is known (the years total is then approximate).
export const profileDate = z
  .string()
  .regex(/^\d{4}(-(0[1-9]|1[0-2]))?$/, "Use YYYY-MM or YYYY")
  .refine(
    (date) => {
      const year = Number(date.slice(0, 4));
      return year >= EARLIEST_PROFILE_YEAR && year <= new Date().getUTCFullYear() + 1;
    },
    { message: `Use a year from ${EARLIEST_PROFILE_YEAR} to next year` },
  );
const optionalDate = profileDate.nullish().transform((v) => v ?? null);

// A list of distinct non-empty strings (case-insensitive), between `min` and `max` long.
const textList = (itemMax: number, min: number, max: number) =>
  z
    .array(nonEmpty(itemMax))
    .min(min)
    .max(max)
    .refine((list) => new Set(list.map((v) => v.toLowerCase())).size === list.length, "No repeats");

// What the User is looking for. The first four are required; setup can't finish without them.
export const preferencesInput = z.object({
  homeCity: nonEmpty(PROFILE_TEXT_LIMITS.short),
  homeState: z.enum(usStates),
  targetTitles: textList(PROFILE_TEXT_LIMITS.name, 1, PROFILE_ENTRY_LIMITS.targetTitles),
  level: z.enum(levels),
  workModes: z
    .array(z.enum(workModes))
    .min(1)
    .refine((list) => new Set(list).size === list.length, "No repeats"),
  acceptablePlaces: textList(PROFILE_TEXT_LIMITS.short, 1, PROFILE_ENTRY_LIMITS.acceptablePlaces),
  relatedRolesAllowed: z.boolean().default(false),
  employmentTypes: z
    .array(z.enum(employmentTypes))
    .min(1)
    .refine((list) => new Set(list).size === list.length, "No repeats")
    .default(["full_time"]),
});
export type PreferencesInput = z.input<typeof preferencesInput>;
export type Preferences = z.output<typeof preferencesInput>;

// Earliest and latest month a date could mean, as months since year 0.
const monthRange = (date: string): [number, number] => {
  const [year, month] = date.split("-").map(Number);
  return month === undefined
    ? [year! * 12, year! * 12 + 11]
    : [year! * 12 + month - 1, year! * 12 + month - 1];
};

export const experienceInput = z
  .object({
    title: nonEmpty(PROFILE_TEXT_LIMITS.name),
    organization: nonEmpty(PROFILE_TEXT_LIMITS.name),
    // What kind of work, for years per field: "Software development", "Nursing".
    field: nonEmpty(PROFILE_TEXT_LIMITS.short),
    kind: z.enum(experienceKinds),
    startDate: profileDate,
    // Null while the entry is ongoing.
    endDate: optionalDate,
    partTime: z.boolean().default(false),
  })
  .refine((e) => !e.endDate || monthRange(e.startDate)[0] <= monthRange(e.endDate)[1], {
    message: "The end can't be before the start",
    path: ["endDate"],
  });

export const educationInput = z.object({
  school: nonEmpty(PROFILE_TEXT_LIMITS.name),
  // "B.S.", "Associate degree", "High school diploma".
  credential: nonEmpty(PROFILE_TEXT_LIMITS.name),
  field: optionalText(PROFILE_TEXT_LIMITS.short),
  endDate: optionalDate,
});

export const certificationInput = z.object({
  name: nonEmpty(PROFILE_TEXT_LIMITS.name),
  issuer: optionalText(PROFILE_TEXT_LIMITS.name),
  earnedDate: optionalDate,
});

export const skillInput = z.object({ name: nonEmpty(PROFILE_TEXT_LIMITS.short) });

export const projectInput = z.object({
  name: nonEmpty(PROFILE_TEXT_LIMITS.name),
  description: optionalText(PROFILE_TEXT_LIMITS.description).transform((v) => v ?? ""),
});

// The Profile's lists of facts, and what each one's entries look like when sent.
export const factInputs = {
  experience: experienceInput,
  education: educationInput,
  certifications: certificationInput,
  skills: skillInput,
  projects: projectInput,
} as const;
export const factKinds = ["experience", "education", "certifications", "skills", "projects"] as const;
export type FactKind = (typeof factKinds)[number];
export type FactInput<K extends FactKind> = z.input<(typeof factInputs)[K]>;
export type ParsedFact<K extends FactKind> = z.output<(typeof factInputs)[K]>;

// An entry that may have come from a Resume, with the words there that show it.
export const MAX_QUOTE_LENGTH = 1_000;
const quoted = <T extends z.ZodType>(entry: T) =>
  entry.and(z.object({ quote: optionalText(MAX_QUOTE_LENGTH) }));

// Setup's Save Profile: the preferences, plus any entries.
export const setupProfileRequest = preferencesInput.extend({
  // The Resume the entries' quotes come from, which becomes the Primary Resume.
  resumeId: z.uuid().optional(),
  experience: z.array(quoted(experienceInput)).max(PROFILE_ENTRY_LIMITS.experience).default([]),
  education: z.array(quoted(educationInput)).max(PROFILE_ENTRY_LIMITS.education).default([]),
  certifications: z.array(quoted(certificationInput)).max(PROFILE_ENTRY_LIMITS.certifications).default([]),
  skills: z.array(quoted(skillInput)).max(PROFILE_ENTRY_LIMITS.skills).default([]),
  projects: z.array(quoted(projectInput)).max(PROFILE_ENTRY_LIMITS.projects).default([]),
});
export type SetupProfileRequest = z.input<typeof setupProfileRequest>;
export type SetupProfile = z.output<typeof setupProfileRequest>;

// Every fact keeps its own id, and the Resume quote it came from (null when the User added
// it by hand: "From your Profile").
const fact = <T extends z.ZodRawShape>(shape: T) =>
  z.object({ id: z.string(), quote: z.string().nullable(), ...shape });

const fieldTotal = z.object({
  field: z.string(),
  months: z.number().int(),
  // A year-only date made this total a guess at the short end.
  approximate: z.boolean(),
});
export type FieldTotal = z.infer<typeof fieldTotal>;

export const profile = z.object({
  preferences: preferencesInput.extend({
    employmentTypes: z.array(z.enum(employmentTypes)),
    relatedRolesAllowed: z.boolean(),
  }),
  experience: z.array(
    fact({
      title: z.string(),
      organization: z.string(),
      field: z.string(),
      kind: z.enum(experienceKinds),
      startDate: z.string(),
      endDate: z.string().nullable(),
      partTime: z.boolean(),
    }),
  ),
  education: z.array(
    fact({
      school: z.string(),
      credential: z.string(),
      field: z.string().nullable(),
      endDate: z.string().nullable(),
    }),
  ),
  certifications: z.array(
    fact({ name: z.string(), issuer: z.string().nullable(), earnedDate: z.string().nullable() }),
  ),
  skills: z.array(fact({ name: z.string() })),
  projects: z.array(fact({ name: z.string(), description: z.string() })),
  // Calculated from the experience entries on every read; never stored.
  years: z.object({ professional: z.array(fieldTotal), internships: z.array(fieldTotal) }),
});
export type Profile = z.infer<typeof profile>;

// GET /api/profile. Null until setup is finished.
export const profileResponse = z.object({ profile: profile.nullable() });
export type ProfileResponse = z.infer<typeof profileResponse>;
