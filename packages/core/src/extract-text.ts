import { Worker } from "node:worker_threads";
import { MAX_RESUME_CHARS } from "@ardua/shared";
import type { ExtractionJob, ExtractionReply } from "./extract-text-worker.ts";

// Turns an uploaded file into plain text, whatever its name claims it is. There is no OCR, so a scan
// has no text.

export type ResumeFileType = "pdf" | "docx";

// wrong_type: neither a PDF nor a Word document. unreadable: damaged, locked, or too slow to read.
export type Extracted =
  { ok: true; type: ResumeFileType; text: string } | { ok: false; refusal: "wrong_type" | "unreadable" };

const TIME_LIMIT_MS = 10_000;
const MEMORY_LIMIT_MB = 256;

// Beside this file: TypeScript in development and tests, and bundled on Vercel.
const WORKER = new URL(
  import.meta.url.endsWith(".ts") ? "./extract-text-worker.ts" : "./extract-text-worker.js",
  import.meta.url,
);

export async function extractText(bytes: Uint8Array, timeLimitMs = TIME_LIMIT_MS): Promise<Extracted> {
  const type = typeOf(bytes);
  if (!type) return { ok: false, refusal: "wrong_type" };
  const reply = await runWorker({ bytes, type, maxChars: 3 * MAX_RESUME_CHARS }, timeLimitMs);
  if (reply === "stopped") return { ok: false, refusal: "unreadable" };
  if (!reply.ok) return { ok: false, refusal: reply.reason === "wrong_type" ? "wrong_type" : "unreadable" };
  return { ok: true, type, text: plainText(reply.text) };
}

// The type a file's first bytes show. A Word document is a zip; the worker checks what's inside.
function typeOf(bytes: Uint8Array): ResumeFileType | null {
  const start = Buffer.from(bytes.subarray(0, 1024)).toString("latin1");
  if (start.includes("%PDF-")) return "pdf";
  return start.startsWith("PK\x03\x04") ? "docx" : null;
}

// Runs the worker, stopping it if it goes over its time or memory.
function runWorker(job: ExtractionJob, timeLimitMs: number): Promise<ExtractionReply | "stopped"> {
  const worker = new Worker(WORKER, {
    workerData: job,
    // Not the main thread's flags, some of which a worker refuses.
    execArgv: [],
    resourceLimits: { maxOldGenerationSizeMb: MEMORY_LIMIT_MB },
  });
  let timer: NodeJS.Timeout;
  return new Promise<ExtractionReply | "stopped">((resolve, reject) => {
    timer = setTimeout(() => resolve("stopped"), timeLimitMs);
    worker.once("message", resolve);
    worker.once("error", (err: NodeJS.ErrnoException) =>
      err.code === "ERR_WORKER_OUT_OF_MEMORY" ? resolve("stopped") : reject(err),
    );
    worker.once("exit", () => resolve("stopped"));
  }).finally(() => {
    clearTimeout(timer);
    void worker.terminate();
  });
}

// Text as it's stored: no characters Postgres can't hold, and no runs of blank space.
export function plainText(text: string): string {
  return (
    text
      // Half a character.
      .replace(/\p{Cs}/gu, "\ufffd")
      .normalize("NFC")
      .replace(/\r\n?/g, "\n")
      // Control characters, and the invisible ones that could hide a contact detail from redaction.
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u0008\u000b-\u001f\u007f\u00ad\u200b-\u200f\u2060\ufeff]/g, "")
      .replace(/[^\S\n]+/g, " ")
      .replace(/ ?\n ?/g, "\n")
      .replace(/\n{3,}/g, "\n\n")
      .trim()
  );
}
