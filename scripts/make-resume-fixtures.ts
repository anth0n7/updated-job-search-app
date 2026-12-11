// Makes the fictional Resume files in packages/core/src/fixtures/resumes from resumes.ts there: PDFs
// with Chromium, and Word files with LibreOffice. Run by hand after changing one:
// npx tsx scripts/make-resume-fixtures.ts
import { execFileSync } from "node:child_process";
import { copyFileSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "@playwright/test";
import {
  FICTIONAL_RESUMES,
  NOT_A_RESUME,
  SCANNED_RESUME,
} from "../packages/core/src/fixtures/resumes/resumes.ts";

const out = fileURLToPath(new URL("../packages/core/src/fixtures/resumes", import.meta.url));
const work = mkdtempSync(path.join(tmpdir(), "resume-fixtures-"));
const office = (file: string, as: string, filter: string) =>
  execFileSync("soffice", ["--headless", "--convert-to", filter, "--outdir", work, path.join(work, file)]) &&
  copyFileSync(path.join(work, file.replace(/\.\w+$/, path.extname(as))), path.join(out, as));

const browser = await chromium.launch();
const page = await browser.newPage();
const pdf = async (html: string, file: string) => {
  await page.setContent(html);
  writeFileSync(
    path.join(out, file),
    await page.pdf({ format: "Letter", margin: { top: "40px", left: "40px" } }),
  );
};
for (const { file, html } of FICTIONAL_RESUMES) {
  const body = `<meta charset="utf-8"><body style="font:14px sans-serif">${html}</body>`;
  if (file.endsWith(".pdf")) {
    await pdf(body, file);
  } else {
    const source = file.replace(/\.docx$/, ".html");
    writeFileSync(path.join(work, source), body);
    office(source, file, "docx:MS Word 2007 XML");
  }
}
// A picture of text: what a scanner makes.
await page.setContent("<h1>Scanned Person</h1><p>Every word here is part of a picture.</p>");
const picture = (await page.screenshot()).toString("base64");
await pdf(`<img src="data:image/png;base64,${picture}" width="500">`, SCANNED_RESUME);
await browser.close();

writeFileSync(path.join(work, "spreadsheet.csv"), "a,b\n1,2\n");
office("spreadsheet.csv", NOT_A_RESUME, "xlsx");
