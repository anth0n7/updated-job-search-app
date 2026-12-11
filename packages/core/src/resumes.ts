import { randomUUID } from "node:crypto";
import {
  MAX_RESUME_BYTES,
  MAX_RESUME_CHARS,
  RESUME_PARSES_PER_DAY,
  type ParseRefusal,
  type ParseResumeResponse,
  type Resume,
  type ResumeParse,
} from "@ardua/shared";
import { and, count, desc, eq, gt, ne } from "drizzle-orm";
import type { AiGateway } from "./ai-gateway.ts";
import type { Clock } from "./clock.ts";
import type { Database, Tx } from "./db/client.ts";
import { aiUsage, resumes, users } from "./db/schema.ts";
import { extractText, plainText, type ResumeFileType } from "./extract-text.ts";
import { redactContactDetails } from "./redact.ts";
import type { ResumeFiles } from "./resume-files.ts";
import { resumeQuestion, verifiedParse } from "./resume-parse.ts";
import type { Viewer } from "./viewer.ts";

// A User's Resumes: taking one in, and having the AI read it. Every function takes the Viewer and
// touches only that account's: another account's Resume reads as not found.

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const DAY_MS = 24 * 60 * 60 * 1000;

// Less text than this isn't a Resume: the file is a scan, or the paste went wrong.
const MIN_RESUME_CHARS = 100;

const CONTENT_TYPES: Record<ResumeFileType, string> = {
  pdf: "application/pdf",
  docx: "application/vnd.openxmlformats-officedocument.wordprocessingml.document",
};

// Why a Resume wasn't taken in. unreadable: almost no text, or it wouldn't open. no_storage: this
// deployment has nowhere to keep files.
export type AddResumeRefusal =
  "not_in_demo" | "too_big" | "wrong_type" | "unreadable" | "too_short" | "too_long" | "no_storage";
export type AddResumeResult = { ok: true; resume: Resume } | { ok: false; refusal: AddResumeRefusal };

export interface ResumeDeps {
  db: Database;
  clock: Clock;
  // Null when there is nowhere to keep files.
  files: ResumeFiles | null;
}

// An uploaded PDF or DOCX.
export async function addResumeFile(
  { db, clock, files }: ResumeDeps,
  viewer: Viewer,
  { fileName, bytes }: { fileName: string; bytes: Buffer },
): Promise<AddResumeResult> {
  const refuse = (refusal: AddResumeRefusal) => ({ ok: false as const, refusal });
  if (viewer.kind === "demo") return refuse("not_in_demo");
  if (bytes.length > MAX_RESUME_BYTES) return refuse("too_big");
  // Copied, since reading a PDF takes over the memory it's given.
  const extracted = await extractText(new Uint8Array(bytes));
  if (!extracted.ok) return refuse(extracted.refusal);
  if (extracted.text.length < MIN_RESUME_CHARS) return refuse("unreadable");
  if (extracted.text.length > MAX_RESUME_CHARS) return refuse("too_long");
  if (!files) return refuse("no_storage");

  const id = randomUUID();
  const blobPath = `resumes/${viewer.userId}/${id}.${extracted.type}`;
  const fileType = CONTENT_TYPES[extracted.type];
  await files.put(blobPath, bytes, fileType);
  try {
    const row = { id, fileName: tidyName(fileName), fileType, sizeBytes: bytes.length, blobPath };
    return {
      ok: true,
      resume: await insertResume(db, viewer, { ...row, text: extracted.text }, clock.now()),
    };
  } catch (err) {
    // Without its row, nothing would ever find the file again.
    await files.delete(blobPath).catch(() => {});
    throw err;
  }
}

// Pasted text.
export async function addResumeText(
  { db, clock }: Pick<ResumeDeps, "db" | "clock">,
  viewer: Viewer,
  pasted: string,
): Promise<AddResumeResult> {
  if (viewer.kind === "demo") return { ok: false, refusal: "not_in_demo" };
  const text = plainText(pasted);
  if (text.length < MIN_RESUME_CHARS) return { ok: false, refusal: "too_short" };
  if (text.length > MAX_RESUME_CHARS) return { ok: false, refusal: "too_long" };
  const row = {
    id: randomUUID(),
    fileName: "Pasted Resume",
    fileType: "text/plain",
    sizeBytes: Buffer.byteLength(text),
    blobPath: null,
    text,
  };
  return { ok: true, resume: await insertResume(db, viewer, row, clock.now()) };
}

// A file's name without any folders or characters that could break a page or a header.
function tidyName(fileName: string): string {
  const name = plainText(fileName).replace(/\s+/g, " ").split(/[/\\]/).at(-1)!.trim();
  return plainText(name.slice(0, 200)) || "Resume";
}

type NewResume = Pick<typeof resumes.$inferInsert, "fileName" | "fileType" | "sizeBytes" | "blobPath"> & {
  id: string;
  text: string;
};

// A User's first Resume becomes the Primary Resume. Holding the account row makes two uploads at once
// take turns.
async function insertResume(
  db: Database,
  viewer: Viewer,
  { text, ...file }: NewResume,
  now: Date,
): Promise<Resume> {
  const redactedText = redactContactDetails(text, viewer.name);
  return db.transaction(async (tx) => {
    await tx.select({ id: users.id }).from(users).where(eq(users.id, viewer.userId)).for("update");
    const [primary] = await tx
      .select({ id: resumes.id })
      .from(resumes)
      .where(and(eq(resumes.userId, viewer.userId), eq(resumes.isPrimary, true)));
    const [row] = await tx
      .insert(resumes)
      .values({
        ...file,
        userId: viewer.userId,
        extractedText: text,
        redactedText,
        isPrimary: !primary,
        createdAt: now,
      })
      .returning();
    return asResume(row!);
  });
}

function asResume(row: typeof resumes.$inferSelect): Resume {
  return {
    id: row.id,
    fileName: row.fileName,
    isPrimary: row.isPrimary,
    createdAt: row.createdAt.toISOString(),
    redactedText: row.redactedText,
  };
}

// The viewer's Resumes, newest first.
export async function listResumes(db: Database, viewer: Viewer): Promise<Resume[]> {
  const rows = await db
    .select()
    .from(resumes)
    .where(eq(resumes.userId, viewer.userId))
    .orderBy(desc(resumes.createdAt), desc(resumes.id));
  return rows.map(asResume);
}

const ownResume = (viewer: Viewer, id: string) => and(eq(resumes.id, id), eq(resumes.userId, viewer.userId));

async function findResume(db: Database, viewer: Viewer, id: string) {
  if (!UUID.test(id)) return null;
  const [row] = await db.select().from(resumes).where(ownResume(viewer, id));
  return row ?? null;
}

// The file as it was uploaded. Null if the Resume isn't the viewer's or has no file.
export async function readResumeFile(
  { db, files }: Pick<ResumeDeps, "db" | "files">,
  viewer: Viewer,
  id: string,
): Promise<{ fileName: string; fileType: string; bytes: Buffer } | null> {
  const resume = await findResume(db, viewer, id);
  const bytes = resume?.blobPath ? await files?.get(resume.blobPath) : null;
  return resume && bytes ? { fileName: resume.fileName, fileType: resume.fileType, bytes } : null;
}

export type ParseResult =
  ({ ok: true } & ParseResumeResponse) | { ok: false; refusal: "not_found" | "not_in_demo" };

// Has the AI read a Resume to fill in the Profile. What it read is kept, so it's read once.
export async function parseResume(
  { db, ai, clock }: { db: Database; ai: AiGateway; clock: Clock },
  viewer: Viewer,
  id: string,
): Promise<ParseResult> {
  if (viewer.kind === "demo") return { ok: false, refusal: "not_in_demo" };
  const resume = await findResume(db, viewer, id);
  if (!resume) return { ok: false, refusal: "not_found" };
  const answer = (parse: ResumeParse | null, refusal: ParseRefusal | null) => ({
    ok: true as const,
    parse,
    refusal,
  });
  if (resume.parseStatus === "parsed") return answer(resume.parse, null);

  let overLimit = false;
  const result = await ai.askInTurn(
    { viewer, purpose: "resume_parse", jobListingId: null, ...resumeQuestion(resume.redactedText) },
    {
      stillNeeded: async (tx) => {
        overLimit = (await parsesToday(tx, viewer, clock.now())) >= RESUME_PARSES_PER_DAY;
        const [now] = await tx
          .select({ parseStatus: resumes.parseStatus })
          .from(resumes)
          .where(ownResume(viewer, id));
        return !overLimit && now?.parseStatus !== "parsed";
      },
      use: async (read) => {
        const parse = verifiedParse(read.answer, resume.redactedText);
        await db.update(resumes).set({ parse, parseStatus: "parsed" }).where(ownResume(viewer, id));
        return { ok: true as const, parse };
      },
    },
  );
  if (result.ok) return answer(result.parse, null);
  if (overLimit) return answer(null, "daily_limit");
  switch (result.refusal) {
    case "failed":
      await db.update(resumes).set({ parseStatus: "failed" }).where(ownResume(viewer, id));
      return answer(null, "failed");
    case "capped":
    case "in_progress":
      return answer(null, result.refusal);
    default:
      return answer(null, "paused");
  }
}

// How many times the AI has read a Resume for this User in the past day. A call that never ran isn't
// counted.
async function parsesToday(tx: Tx, viewer: Viewer, now: Date): Promise<number> {
  const [row] = await tx
    .select({ n: count() })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.userId, viewer.userId),
        eq(aiUsage.purpose, "resume_parse"),
        ne(aiUsage.status, "released"),
        gt(aiUsage.at, new Date(now.getTime() - DAY_MS)),
      ),
    );
  return row!.n;
}
