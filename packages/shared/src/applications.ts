import { z } from "zod";
import { stages, workModes } from "./job-listings.ts";
import { matchLabels } from "./matches.ts";

// Text length caps, checked by the server on every edit (the UI only mirrors them).
export const APPLICATION_TEXT_LIMITS = {
  note: 2_000,
  title: 200,
  companyName: 200,
  locationText: 200,
  salaryText: 100,
  description: 20_000,
} as const;

const nonEmpty = (max: number) => z.string().trim().min(1).max(max);
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullish()
    .transform((v) => (v ? v : null));

// Save a Job Listing as an Application, at Stage Saved.
export const saveApplicationRequest = z.object({ jobListingId: z.uuid() });
export type SaveApplicationRequest = z.infer<typeof saveApplicationRequest>;

// "Add a job you found elsewhere": a hand-added Job Listing, private to its owner, and its Application.
export const addElsewhereRequest = z.object({
  title: nonEmpty(APPLICATION_TEXT_LIMITS.title),
  companyName: nonEmpty(APPLICATION_TEXT_LIMITS.companyName),
  locationText: optionalText(APPLICATION_TEXT_LIMITS.locationText),
  workMode: z.enum(workModes).nullish().default(null),
  salaryText: optionalText(APPLICATION_TEXT_LIMITS.salaryText),
  description: optionalText(APPLICATION_TEXT_LIMITS.description),
});
export type AddElsewhereRequest = z.input<typeof addElsewhereRequest>;
// The hand-added Job Listing as the server stores it, after parsing.
export type HandAddedJobListingInput = z.output<typeof addElsewhereRequest>;

export const updateApplicationRequest = z.object({
  // The Resume sent with this Application; null clears it.
  resumeSentId: z.uuid().nullable(),
});
export type UpdateApplicationRequest = z.infer<typeof updateApplicationRequest>;

// A Stage change, dated. `at` defaults to now.
export const addStageChangeRequest = z.object({
  stage: z.enum(stages),
  at: z.iso.datetime({ offset: true }).optional(),
});
export type AddStageChangeRequest = z.infer<typeof addStageChangeRequest>;

export const editStageChangeRequest = z
  .object({ stage: z.enum(stages).optional(), at: z.iso.datetime({ offset: true }).optional() })
  .refine((v) => v.stage !== undefined || v.at !== undefined, "Nothing to change");
export type EditStageChangeRequest = z.infer<typeof editStageChangeRequest>;

export const addNoteRequest = z.object({
  body: nonEmpty(APPLICATION_TEXT_LIMITS.note),
  at: z.iso.datetime({ offset: true }).optional(),
});
export type AddNoteRequest = z.infer<typeof addNoteRequest>;

export const editNoteRequest = z
  .object({
    body: nonEmpty(APPLICATION_TEXT_LIMITS.note).optional(),
    at: z.iso.datetime({ offset: true }).optional(),
  })
  .refine((v) => v.body !== undefined || v.at !== undefined, "Nothing to change");
export type EditNoteRequest = z.infer<typeof editNoteRequest>;

// One entry in an Application's timeline: a Stage change or a note.
export const timelineEntry = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("stage"), id: z.string(), stage: z.enum(stages), at: z.iso.datetime() }),
  z.object({ kind: z.literal("note"), id: z.string(), body: z.string(), at: z.iso.datetime() }),
]);
export type TimelineEntry = z.infer<typeof timelineEntry>;

// The Application tab in the job details panel.
export const applicationDetails = z.object({
  id: z.string(),
  jobListingId: z.string(),
  stage: z.enum(stages),
  resumeSentId: z.string().nullable(),
  // The viewer's Resumes, to choose which one was sent.
  resumes: z.array(z.object({ id: z.string(), fileName: z.string() })),
  // Deleting the Application also deletes a hand-added Job Listing.
  handAdded: z.boolean(),
  // Oldest first: Stage changes and notes in date order.
  timeline: z.array(timelineEntry),
});
export type ApplicationDetails = z.infer<typeof applicationDetails>;

// One row on the Applications page.
export const applicationRow = z.object({
  id: z.string(),
  stage: z.enum(stages),
  updatedAt: z.iso.datetime(),
  jobListing: z.object({
    id: z.string(),
    title: z.string(),
    companyName: z.string(),
    companyDomain: z.string().nullable(),
    locationText: z.string().nullable(),
    handAdded: z.boolean(),
    // As in the job details panel.
    closedAt: z.iso.datetime().nullable(),
    listingChangedAt: z.iso.datetime().nullable(),
  }),
  matchLabel: z.enum(matchLabels).nullable(),
  // The newest note, shown under the title.
  lastNote: z.string().nullable(),
});
export type ApplicationRow = z.infer<typeof applicationRow>;

export const applicationsResponse = z.object({ applications: z.array(applicationRow) });
export type ApplicationsResponse = z.infer<typeof applicationsResponse>;

export const deleteApplicationResponse = z.object({ deletedJobListing: z.boolean() });
export type DeleteApplicationResponse = z.infer<typeof deleteApplicationResponse>;
