import { z } from "zod";
import { factKinds, levels } from "./profile.ts";

// Limits on a Resume, checked by the server (the UI only mirrors them).
export const MAX_RESUME_BYTES = 4 * 1024 * 1024;
export const MAX_RESUME_CHARS = 20_000;
export const RESUME_PARSES_PER_DAY = 5;
export const MAX_RESUMES = 10;

// Shown for a file with almost no text, such as a scan, or one that can't be opened.
export const UNREADABLE_RESUME = "We couldn't read this file. Paste the text or upload another.";
export const RESUME_TOO_BIG = "That file is too big. A Resume can be up to 4 MB.";

// Whether the AI has read a Resume to fill in the Profile. A failed one may be tried again.
export const resumeParseStatuses = ["not_parsed", "parsed", "failed"] as const;

// What the AI read from a Resume, kept with it. Every entry fits the Profile and has a quote that
// code found in the Resume.
const quote = z.string();
export const resumeParse = z.object({
  // Suggestions for the fields the User must confirm; empty when the Resume doesn't say.
  homeCity: z.string(),
  homeState: z.string(),
  targetTitles: z.array(z.string()),
  level: z.enum(levels).nullable(),
  experience: z.array(
    z.object({
      quote,
      title: z.string(),
      organization: z.string(),
      field: z.string(),
      kind: z.string(),
      startDate: z.string(),
      endDate: z.string().nullable(),
      partTime: z.boolean(),
    }),
  ),
  education: z.array(
    z.object({
      quote,
      school: z.string(),
      credential: z.string(),
      field: z.string().nullable(),
      endDate: z.string().nullable(),
    }),
  ),
  certifications: z.array(
    z.object({ quote, name: z.string(), issuer: z.string().nullable(), earnedDate: z.string().nullable() }),
  ),
  skills: z.array(z.object({ quote, name: z.string() })),
  projects: z.array(z.object({ quote, name: z.string(), description: z.string() })),
  // How many facts were left out: their quotes weren't in the Resume, or something a Profile entry
  // needs (such as dates) was missing.
  leftOut: z.object({ unverified: z.number().int(), incomplete: z.number().int() }),
});
export type ResumeParse = z.infer<typeof resumeParse>;

export const resume = z.object({
  id: z.string(),
  fileName: z.string(),
  isPrimary: z.boolean(),
  createdAt: z.string(),
  // When the Profile was updated from it, which happens once; null until then.
  profileUpdatedAt: z.string().nullable(),
  // The text with the contact details we can detect taken out: all an AI ever sees.
  redactedText: z.string(),
});
export type Resume = z.infer<typeof resume>;

// GET /api/resumes, newest first.
export const resumesResponse = z.object({ resumes: z.array(resume) });
export type ResumesResponse = z.infer<typeof resumesResponse>;

// PUT /api/resumes/:id/primary and DELETE /api/resumes/:id answer with the same list. Deleting the
// Primary Resume while there are others needs ?newPrimary=<id>.

// Something a Resume would add to the Profile, or change in an entry already there.
export const profileChange = z.object({
  id: z.string(),
  type: z.enum(["add", "change"]),
  kind: z.enum(factKinds),
  quote: z.string(),
  // The Profile entry as it would be, and as it is now (null when added).
  entry: z.record(z.string(), z.unknown()),
  current: z.record(z.string(), z.unknown()).nullable(),
});
export type ProfileChange = z.infer<typeof profileChange>;

// GET /api/resumes/:id/profile-changes, once the AI has read the Resume.
export const profileChangesResponse = z.object({ changes: z.array(profileChange) });
export type ProfileChangesResponse = z.infer<typeof profileChangesResponse>;

// POST /api/resumes/:id/profile-changes: makes the ones the User ticked, by id. Answers with the Profile.
export const acceptChangesRequest = z.object({ accept: z.array(z.string().max(50)).max(500) });

// POST /api/resumes/text. (A file goes to POST /api/resumes/file as the request's body, with its
// name, URL-encoded, in X-File-Name.)
export const pasteResumeRequest = z.object({
  // Room over MAX_RESUME_CHARS, which is checked once blank space is tidied, with its own message.
  text: z.string().max(4 * MAX_RESUME_CHARS),
});

// Why a Resume couldn't be read by the AI. daily_limit: RESUME_PARSES_PER_DAY.
export const parseRefusals = ["capped", "paused", "failed", "in_progress", "daily_limit"] as const;
export type ParseRefusal = (typeof parseRefusals)[number];

// POST /api/resumes/:id/parse: what the AI read, now or before, or why it couldn't.
export const parseResumeResponse = z.object({
  parse: resumeParse.nullable(),
  refusal: z.enum(parseRefusals).nullable(),
});
export type ParseResumeResponse = z.infer<typeof parseResumeResponse>;
