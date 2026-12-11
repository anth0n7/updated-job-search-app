// Reads the text of one PDF or DOCX, in a worker thread (see extract-text.ts) so that a file that
// takes too long or too much memory can be stopped. Plain Node runs this file, so it imports only
// packages. scripts/bundle-api.mjs bundles it for Vercel.
import { parentPort, workerData } from "node:worker_threads";
import { strFromU8, unzipSync } from "fflate";
import { getDocumentProxy } from "unpdf";

export interface ExtractionJob {
  bytes: Uint8Array;
  type: "pdf" | "docx";
  // Stop reading after about this many characters.
  maxChars: number;
}
// wrong_type: a zip that isn't a Word document. broken: damaged, or locked with a password.
export type ExtractionReply = { ok: true; text: string } | { ok: false; reason: "wrong_type" | "broken" };

async function pdfText({ bytes, maxChars }: ExtractionJob): Promise<string> {
  const pdf = await getDocumentProxy(bytes, { verbosity: 0 });
  let text = "";
  for (let n = 1; n <= pdf.numPages && text.length <= maxChars; n++) {
    const { items } = await (await pdf.getPage(n)).getTextContent();
    for (const item of items) if ("str" in item) text += item.str + (item.hasEOL ? "\n" : "");
    text += "\n";
  }
  return text;
}

// A DOCX is a zip whose word/document.xml holds the text. Unzipped, it may be at most this big: a
// small zip can otherwise hold gigabytes.
const MAX_DOCUMENT_BYTES = 20 * 1024 * 1024;
const DOCUMENT = "word/document.xml";

// What in the document makes text: words, tabs, and the ends of lines. Everything else is formatting.
const PIECES = /<w:t(?:\s[^>]*)?>([^<]*)<\/w:t>|<w:tab\/>|<w:(?:br|cr)\b[^>]*>|<w:noBreakHyphen\/>|<\/w:p>/g;
const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const unescape = (xml: string) =>
  xml.replace(/&(?:#x([\da-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, decimal, name) => {
    if (name) return ENTITIES[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(decimal);
    return code <= 0x10ffff ? String.fromCodePoint(code) : "";
  });

function docxText({ bytes }: ExtractionJob): string | null {
  let tooBig = false;
  const files = unzipSync(bytes, {
    filter: (file) => {
      if (file.name !== DOCUMENT) return false;
      tooBig = file.originalSize > MAX_DOCUMENT_BYTES;
      return !tooBig;
    },
  });
  if (tooBig) throw new Error("The document is too big unzipped");
  const document = files[DOCUMENT];
  if (!document) return null;
  // Word writes a text box twice, the second time for old versions.
  const xml = strFromU8(document).replace(/<mc:Fallback>.*?<\/mc:Fallback>/gs, "");
  let text = "";
  for (const [piece, words] of xml.matchAll(PIECES)) {
    if (words !== undefined) text += unescape(words);
    else if (piece === "<w:tab/>") text += "\t";
    else if (piece === "<w:noBreakHyphen/>") text += "-";
    else text += "\n";
  }
  return text;
}

async function read(job: ExtractionJob): Promise<ExtractionReply> {
  try {
    const text = job.type === "pdf" ? await pdfText(job) : docxText(job);
    return text === null ? { ok: false, reason: "wrong_type" } : { ok: true, text };
  } catch {
    return { ok: false, reason: "broken" };
  }
}

parentPort!.postMessage(await read(workerData as ExtractionJob));
