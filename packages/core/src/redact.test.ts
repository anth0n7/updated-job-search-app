import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { extractText, plainText } from "./extract-text.ts";
import { FICTIONAL_RESUMES, NOT_A_RESUME, SCANNED_RESUME } from "./fixtures/resumes/resumes.ts";
import { redactContactDetails } from "./redact.ts";
import { quoteAppears } from "./verify-quote.ts";

const fixture = (file: string) =>
  new Uint8Array(readFileSync(new URL(`./fixtures/resumes/${file}`, import.meta.url)));
const words = (text: string) => text.replace(/\s+/g, " ");

describe("a fictional Resume's file, read and redacted", () => {
  it.each(FICTIONAL_RESUMES)("$file", async ({ file, name, contact, keeps }) => {
    const extracted = await extractText(fixture(file));
    if (!extracted.ok) throw new Error(extracted.refusal);
    expect(extracted.type).toBe(file.split(".").at(-1));

    const redacted = redactContactDetails(extracted.text, name);

    for (const detail of contact) expect(words(redacted)).not.toContain(detail);
    for (const kept of keeps) {
      expect(quoteAppears(kept, redacted), `"${kept}" is missing from:\n${redacted}`).toBe(true);
    }
    // A saved copy is redacted again when it's read, which mustn't take out more.
    expect(redactContactDetails(redacted, name)).toBe(redacted);
  });
});

describe("reading a file", () => {
  it("finds no text in a scan", async () => {
    expect(await extractText(fixture(SCANNED_RESUME))).toEqual({ ok: true, type: "pdf", text: "" });
  });

  it("refuses a zip that isn't a Word document", async () => {
    expect(await extractText(fixture(NOT_A_RESUME))).toEqual({ ok: false, refusal: "wrong_type" });
  });

  it("goes by what's in the file, not its name", async () => {
    const text = new TextEncoder().encode("resume.pdf: a plain text file");
    expect(await extractText(text)).toEqual({ ok: false, refusal: "wrong_type" });
  });

  it.each([
    ["PDF", "nurse.pdf"],
    ["Word document", "welder.docx"],
  ])("can't read a damaged %s", async (_type, file) => {
    const cut = fixture(file).slice(0, 900);
    expect(await extractText(cut)).toEqual({ ok: false, refusal: "unreadable" });
  });

  it("gives up after its time limit", async () => {
    expect(await extractText(fixture("nurse.pdf"), 1)).toEqual({ ok: false, refusal: "unreadable" });
  });

  it("drops what Postgres can't store", () => {
    expect(plainText("a\u0000b \t c\r\n\n\n\nd\ud800")).toBe("ab c\n\nd�");
  });
});

describe("redacting contact details", () => {
  it.each([
    ["Write to jo.lee+jobs@mail.example.co.uk.", "Write to [EMAIL]."],
    ["jo (at) example (dot) com", "[EMAIL]"],
    ["+1 (614) 555-0142", "[PHONE]"],
    ["614–555–0142 x12", "[PHONE]"],
    ["Akron, OH, 614-555-0142, jo@example.com", "Akron, OH, [PHONE], [EMAIL]"],
    ["614.555.0142, ext. 12, Akron, OH", "[PHONE], Akron, OH"],
    ["Akron, OH,614-555-0142,(614) 555-0143", "Akron, OH,[PHONE],[PHONE]"],
    ["See https://jolee.example/cv, then call", "See [URL], then call"],
    ["jolee.dev | linkedin.com/in/jo-\nlee", "[URL] | [URL]"],
    ["12 Oak Lane, Akron, OH 44301", "[ADDRESS], Akron, OH [ZIP]"],
    ["PO Box 9, Akron, OH", "[ADDRESS], Akron, OH"],
    ["221B East 5th St., Unit 3, Akron, OH", "[ADDRESS], Akron, OH"],
    ["Jo Lee", "[NAME]"],
    ["JO M. LEE", "[NAME]"],
    ["Lee, Jo", "[NAME]"],
    ["Jo\nLee\nAkron, OH", "[NAME]\nAkron, OH"],
  ])("%j becomes %j", (text, redacted) => {
    expect(redactContactDetails(text, "Jo Lee")).toBe(redacted);
  });

  it.each([
    "Sales Associate, 2019-2021, 2021 – 2024",
    "Node.js, ASP.NET, Socket.IO, Vue.js, C#",
    "Organized the 2022 Food Drive and 2021 Blood Drive",
    "Opened 20 Accounts Across St. Louis",
    "Served 1,200,000 customers and $4,100,000 in sales",
    "Robert E. Lee High School, Akron, OH",
    "Joined Leeward Labs",
  ])("leaves %j alone", (text) => {
    expect(redactContactDetails(text, "Jo Lee")).toBe(text);
  });

  it("redacts nothing for an account without a name", () => {
    expect(redactContactDetails("Jo Lee, Akron, OH", " ")).toBe("Jo Lee, Akron, OH");
  });
});
