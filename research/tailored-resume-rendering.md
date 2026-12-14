# How can a Tailored Resume be rendered and downloaded for free?

Research for [#63](https://github.com/anth0n7/updated-job-search-app/issues/63), under the Phase 2 map [#62](https://github.com/anth0n7/updated-job-search-app/issues/62). Researched 2026-12-14.

Each claim gives its source. **[measured]** means I ran it myself in a scratch project (Node 22.23.5, the repo's `engines` version), outside the repo, with the library versions listed below. **[unverified]** means I could not confirm it from a primary source or a test.

## The short answer

- **Generate both files from structured data, on the server, inside the existing `/api` function.** Use `docx` for the DOCX and `pdfkit` or `@react-pdf/renderer` for the PDF. All three are MIT, pure JavaScript, and render a one-page Resume in tens of milliseconds. Each one is under 1.5 MB once bundled, which is far below Vercel's 250 MB limit.
- **The structure does not exist yet, and the current parse can't supply it.** `ResumeParse` and the Profile tables keep titles, organizations, dates, skills and one-sentence project summaries. They don't keep bullets, the summary, section order or contact details. Rebuilding a Resume needs a new structuring step over `extracted_text`, and the repo's existing quote check (`quoteAppears`) can verify each line of it.
- **Editing an uploaded DOCX in place is realistic as an opt-in fallback**, for DOCX uploads only. It works when a Resume Change replaces whole paragraphs, such as a bullet. It yields a DOCX only, because turning the User's own layout into a PDF needs LibreOffice or Chromium, and neither is free to run here.
- **For ATS readability, the only first-party, specific list found is Greenhouse's.** It names columns, tables, headers and footers, contact details in headers or text boxes, graphics, image-only files, and letter-spaced text as causes of a bad parse. A generated single-column file with real text and standard headings avoids all of them.

## What the repo has today

Sources: `packages/core/src/db/schema.ts`, `packages/shared/src/resumes.ts`, `packages/core/src/resumes.ts`, `packages/core/src/extract-text.ts`, `packages/core/src/extract-text-worker.ts`, `packages/core/src/resume-parse.ts`, `packages/core/src/verify-quote.ts`, `scripts/bundle-api.mjs`, `vercel.json`.

- **`resumes` row**: `extracted_text`, `redacted_text`, `parse` (jsonb `ResumeParse`), `parse_status`, `blob_path`, `file_type`, `is_primary`. `blob_path` is null for pasted and seeded Resumes, so **not every Resume has an original file**. Limits: 4 MB file, 20,000 characters, 10 Resumes.
- **Extraction** runs in a worker thread with a 10 s and 256 MB cap:
  - **PDF**: `unpdf` `getTextContent()`, which joins text items in content-stream order. There is no OCR.
  - **DOCX**: `fflate` unzips the file and reads **only `word/document.xml`**, joining `<w:t>` runs and turning `</w:p>` into a newline. **Headers and footers (`word/header*.xml`, `word/footer*.xml`) are never read**, so contact details placed there are missing from `extracted_text`. Text boxes are kept once, because the `mc:Fallback` copy is stripped. Table cells come out as plain lines.
  - Then `plainText()` tidies the text: NFC, no control characters, single spaces, at most one blank line in a row. **Bold, italics, bullet glyphs, indentation and columns are gone at this point.**
- **`ResumeParse`** (what Haiku reads, kept only if each fact's quote is found in the text):
  - `experience[]`: title, organization, field, kind, start and end dates, and a quote of 1 to 20 words, which the prompt asks to "hold the title and organization".
  - `education[]` and `certifications[]`.
  - `skills[]`: names, at most 40.
  - `projects[]`: name, plus a description the AI writes as "one sentence".
  - `homeCity` and `homeState`, `targetTitles`, `level`.
- **Profile tables** (`skills`, `experience_entries`, `education_entries`, `certifications`, `projects`) mirror the same fields, each with `quote` and `resume_id`.
- **The AI only ever sees `redacted_text`.** Contact details are replaced by `[NAME]`, `[EMAIL]`, `[PHONE]`, `[URL]`, `[ADDRESS]`, `[ZIP]` (`redact.ts`).
- **Bundling**: `scripts/bundle-api.mjs` uses esbuild to bundle the whole Express app into one ESM file (`packages/api/dist/vercel.js`). Files read at runtime must be shipped through `vercel.json` `functions["api/index.js"].includeFiles`, which is already done for `extract-text-worker.js`.

## 1. Rebuilding sections

### From the existing parse and Profile alone: not enough

`ResumeParse` and the Profile tables have **no field** for any of the following:

| Missing                                                                                          | Why it matters                                                                                                                                                            |
| ------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| The experience bullets (accomplishments)                                                         | These are most of a Resume, and they are what tailoring edits.                                                                                                            |
| A summary or objective                                                                           | Often the first thing tailored.                                                                                                                                           |
| Contact block                                                                                    | Redacted before the AI sees the text, and never parsed. `users` holds the name and email only.                                                                            |
| Section order, headings, and other sections (awards, publications, languages, volunteer details) | These can't be reproduced.                                                                                                                                                |
| Project descriptions in the User's words                                                         | `projects.description` is an AI-written sentence, not a quote. Printing it as the User's text would break the honesty rule unless the User accepts it as a Resume Change. |

A Resume rebuilt from these tables would be a skeleton: headings, job titles and dates, a skills list. It is useful only as a fallback for pasted or messy Resumes, or as the Loose-Match-style "from Profile" Resume that Phase 3 owns.

### From `extracted_text`: workable, with one new AI step and code verification

The natural fit with the existing pattern:

1. One structured-output call, possibly merged into the tailoring run, reads `redacted_text`. It returns ordered sections, each with a heading, entries (title, organization, dates, location) and **bullet lines copied verbatim**.
2. Code keeps each line only if `quoteAppears(line, redactedText)` holds. That check already ignores case, punctuation, line breaks and spaces lost in extraction (`verify-quote.ts`). Whatever fails is reported, like `leftOut` today.
3. Code fills the contact block outside the AI, from `extracted_text` or the account, so the AI never sees it. **[unverified design]** One way: the AI returns the header lines with their redaction labels, and code maps each label back to the original string at the same position. This needs a prototype.

**What breaks:**

- **Reading order in multi-column PDFs.**
  - **[measured]** The same two-column page was drawn two ways and read back with `unpdf`, the repo's extractor. Drawn column by column, it extracted cleanly. Drawn row by row, the columns interleaved: `SKILLS, EXPERIENCE, TypeScript, Engineer, Acme 2020-2024, Postgres, Built billing system, …`. So the order depends on the app that made the PDF, not on how the page looks.
  - Textkernel, a commercial parser vendor, describes the same failure: without column detection "the system would mix bits and pieces of each column together", and its trained detector raised well-rendered column CVs from 62% to 90% ([Textkernel](https://textkernel.com/learn-support/blog/improving-extraction-from-column-resumes)).
  - An AI can often untangle interleaved text, but verbatim-quote checking then fails whenever a bullet was split around another column's words.
- **Contact details in DOCX headers and footers** are lost at extraction (see above). Greenhouse lists "name and contact information in the header, footer, or text box" as a cause of a bad parse ([Greenhouse](https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse)), so this layout is common enough to plan for. Fix: read `header*.xml` and `footer*.xml` too, a small change in `extract-text-worker.ts`.
- **Bullets that wrap** in a PDF become several lines, and the bullet glyph may or may not survive. The AI has to rejoin them. Verification still works, because `quoteAppears` ignores line breaks.
- **Tables used for layout** in DOCX flatten into one cell per line, which loses which date belongs to which job.
- **Formatting** (bold job titles, italic dates) is gone, so the rebuilt Resume uses the app's own template, not the User's look.
- **Scans** are already refused (no OCR).
- **Pasted Resumes** have no layout at all, but their text is usually in reading order, which is the easiest case.

**[unverified]** How often real User Resumes fall into each case. A prototype over the seeded and demo Resumes, plus a handful of real-world two-column templates, would measure the line-verification rate.

## 2. Libraries for generating files

Versions and unpacked sizes are from the npm registry (`npm view <pkg> version dist.unpackedSize license`). Unpacked size includes every build a package ships (UMD, ESM, CJS, maps, types), so the **bundled size is the one that matters** for the function.

| Package                                                | Version          | License          | npm unpacked         | **esbuild, node, minified [measured]** | gzip   | Import + first render, later renders [measured] |
| ------------------------------------------------------ | ---------------- | ---------------- | -------------------- | -------------------------------------- | ------ | ----------------------------------------------- |
| `docx` (DOCX)                                          | 9.16.2           | MIT              | 20.6 MB              | **227 KB**                             | 68 KB  | 25 ms + 38 ms, then 11 ms                       |
| `pdfkit` (PDF)                                         | 0.21.0           | MIT              | 4.8 MB               | **470 KB** + data files                | 152 KB | 64 ms + 21 ms, then 8 ms                        |
| `@react-pdf/renderer` (PDF, uses pdfkit)               | 4.9.2            | MIT              | 0.3 MB (+ deps)      | **1.49 MB** + data files               | 487 KB | 172 ms + 100 ms, then 36 ms                     |
| `pdfmake` (PDF, uses pdfkit)                           | 0.3.16           | MIT              | 12.1 MB              | not measured                           |        |                                                 |
| `jspdf` (PDF, browser-first)                           | 4.2.1            | MIT              | 30.2 MB              | not measured                           |        |                                                 |
| `pdf-lib` (PDF, low-level, no text layout)             | 1.17.1           | MIT              | 19.5 MB              | not measured                           |        |                                                 |
| `puppeteer-core` + `@sparticuz/chromium` (HTML to PDF) | 26.1.0 / 158.0.1 | Apache-2.0 / MIT | 6.6 MB + **76.5 MB** | not measured                           |        |                                                 |

All renders were of a one-page sample: a name, contact line, summary, 4 jobs with 5 bullets each, education and skills. The process peaked at 66 to 125 MB RSS. Output sizes: DOCX 9.9 KB, PDF 2 to 3 KB.

**Fit with Vercel Hobby limits** ([Vercel Functions Limits](https://vercel.com/docs/functions/limitations), updated 2026-08-24):

- 250 MB uncompressed bundle.
- 2 GB / 1 vCPU memory.
- 300 s maximum duration.
- Request and response bodies of 4.5 MB.

Every pure-JS option fits by two orders of magnitude, and Resume files are kilobytes. Rendering adds well under a second of CPU per download, so it doesn't threaten the free allowance. **[unverified]** I didn't pull the exact Hobby monthly CPU allowance from [Vercel Limits](https://vercel.com/docs/limits).

**Chromium (HTML to PDF) is the poor fit.**

- Vercel's own page says `@sparticuz/chromium` "ships a compressed Chromium binary inside the package, so the binary counts toward the function's bundle size", and that the docs for it recommend "1,600 MB or more" of memory ([Vercel](https://vercel.com/docs/functions/limitations#running-puppeteer-and-headless-chromium)).
- The workaround, `chromium-min`, downloads the browser at cold start.
- Too heavy for one shared Express function that also serves every other route.

**Bundling gotchas [measured]:**

- **`docx`** bundles into the existing esbuild setup and runs as is.
- **`pdfkit`**, and therefore `@react-pdf/renderer`, **fails once bundled**:
  - First, `ENOENT … data.trie`: `unicode-properties`, which `fontkit` uses, reads that file from disk at import.
  - Then the standard fonts. pdfkit's own error says: _"Cannot load the standard font "Helvetica" from pdfkit's package directory, which is not available once pdfkit is bundled into another file. Either mark pdfkit as external in the bundler, or import the fonts the document uses from "pdfkit/standard-fonts/<Name>" and pass them to registerStdFonts() before creating the document."_
  - Fixes: register the fonts as that message says, and ship `data.trie` through `includeFiles`, the same mechanism already used for the extraction worker. Or embed one TTF font, which also gives better glyph coverage than the 14 standard fonts.
  - **[unverified]** Whether `includeFiles` alone is enough on Vercel, or whether marking pdfkit `external` gets it traced into the function. Try it on a preview deploy.
- **`@react-pdf/renderer` text-layout trap [measured]**:
  - With `textAlign: "justify"` in a narrow box, the extracted text came back letter-spaced (`"I m p l e m e n t e d"`, `"o b s e r v a b i l i t y"`), with single-letter items and a hyphenated split (`"internationaliza-", "t", "i", "o", "n"`).
  - Greenhouse names "A resume with spaces between the letters" as a parse-failure cause ([Greenhouse](https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse)).
  - Hyphenation is on by default, English (`en-us`), with `hyphenationPenalty` 600 for unjustified text. It can be turned off by returning the word unchanged from `Font.registerHyphenationCallback` ([react-pdf fonts](https://react-pdf.org/fonts)).
  - With justify off and the callback set, the text extracted cleanly.
  - Rule for either PDF library: **left-aligned text, hyphenation off**.
- **Real text [measured]**: the three generated files (docx, pdfkit, react-pdf, all left-aligned) were read back through the repo's own extraction path: `unpdf` for PDFs, `word/document.xml` for DOCX. All of them came back as clean, in-order text with standard headings.

**Server or browser?**

- **Browser.** `@ardua/web` may import only `@ardua/shared`, so rendering there means the data model and template live in `shared`. Measured browser bundles: `docx` 227 KB min / 68 KB gzip, `@react-pdf/renderer` 1.31 MB min / 477 KB gzip. Both would need a lazy `import()` on the download button. Rendering in the browser costs the function nothing, but it can't produce the **locked "Resume sent" file at Applied** (#62) without the browser uploading it back.
- **Server (recommended).** One `GET /api/applications/:id/tailored-resume.(pdf|docx)` route renders on demand from the stored structured Tailored Resume. That keeps one template in `core`. At Applied, the server renders once and puts the file in Blob, next to the original Resumes, so the Resume sent is a fixed file. The cost is tens of milliseconds per download and up to about 1.5 MB more bundle for the PDF.

## 3. Editing an uploaded DOCX in place

**Library support.** `docx`'s `patchDocument` replaces **placeholders** such as `{{name}}` in an existing file. Its type docs say it "searches for placeholder text (e.g., {{name}}), and replaces it with the provided content while preserving the original document structure and optionally the original formatting", with a `keepOriginalStyles` option (`docx` 9.16.2 `dist/index.d.ts`). `docxtemplater` is also template-tag based. Its core is free (MIT/GPLv3), and "Advanced features require paid modules" ([docxtemplater FAQ](https://docxtemplater.com/docs/faq/)). **A User's uploaded Resume has no placeholders**, so neither library does this job off the shelf.

**What a run is.** A paragraph's text is split into runs, each "a region of text with a common set of properties" (ISO/IEC 29500, quoted in [Microsoft Learn: Working with runs](https://learn.microsoft.com/en-us/office/open-xml/word/working-with-runs)). Any change in bold, italics, font, or spell-check state starts a new run. So a phrase seldom appears as one string in the XML.

**[measured] Prototype of paragraph-level replacement**, about 30 lines using `fflate`, which the repo already depends on:

- **Input**: a DOCX whose bullet is split into 4 runs: `Led ` in bold, `migration of billing to `, `PostgreSQL` in italics, `, saving 30%.`. Contact details are in a header.
- **What failed**: a plain substring search for `billing to PostgreSQL` in the XML found nothing.
- **What worked**: matching each paragraph's joined `<w:t>` text exactly. The script found the bullet, then rewrote it as one run. It kept the paragraph's `<w:pPr>`, so the bullet and style stayed, and it took the first run's `<w:rPr>`.
- **Result**: LibreOffice 24.2.7 opened the edited file headless, kept the header and both bullets, and rendered the new wording.
- **Why it fits the repo**: the repo's DOCX extractor builds `extracted_text` by joining the same `<w:t>` runs per paragraph. So a quote or bullet found in `extracted_text` maps straight back to one `<w:p>`.

**Realistic, with these limits:**

- **DOCX uploads only.** It doesn't apply to PDFs or pasted Resumes.
- **Mixed formatting inside an edited paragraph is lost.** The bold "Led" in the example became plain. Keeping it means diffing at the run level, which is much more work.
- **Paragraph wrappers are dropped.** Hyperlinks, fields, content controls (`w:sdt`) and tracked changes (`w:ins`, `w:del`) inside an edited paragraph would be removed. Code should refuse to edit those paragraphs and fall back to the generated Resume.
- **Adding a bullet** means cloning a neighbouring `<w:p>`. Removing one is simple. Longer text can push the Resume onto a second page, and nothing can tell that without a layout engine.
- **DOCX only, no PDF.** Converting the User's own layout to PDF needs LibreOffice or Chromium, which rules out the free function (see above). The User can save as PDF from Word or Google Docs.
- **It keeps the User's ATS problems.** A two-column or header-contact layout stays that way. The UI should say so.
- **[unverified]** That Microsoft Word, as opposed to LibreOffice, opens the edited file without a repair prompt. The edit keeps the schema order (`pPr` before `r`, `rPr` first in `r`), but this needs a test in Word or Google Docs.

## 4. What applicant tracking systems read well

**First-party: Greenhouse**, [Unsuccessful resume parse](https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse). It lists these causes of a partial or failed parse:

- "Resumes that have a columned layout"
- "Complex resumes with tables, headers, and footers"
- "Resumes with the name and contact information in the header, footer, or text box"
- "Resumes that include graphics, photos, or word art"
- "Resumes that are uploaded as an image, rather than a document"
- "A resume with spaces between the letters"
- "Resumes without clear sections and differing formats throughout each section"
- "Resumes with incomplete job titles"
- Files over 2.5 MB can't be parsed.

Greenhouse also accepts `.doc, .docx, .pdf, .rtf, .txt` ([supported file types](https://support.greenhouse.io/hc/en-us/articles/360052218132-Supported-file-types-for-resumes-and-cover-letters)).

**First-party parser vendor: Textkernel.** Column layouts mix columns together unless the parser detects them, and even its trained detector is imperfect ([Textkernel](https://textkernel.com/learn-support/blog/improving-extraction-from-column-resumes)).

**[unverified] Lever, Workday, iCIMS:**

- Lever's help article on resume parsing returned 403 or an empty page to my fetches.
- Workday's admin guide covers parsing as a recruiter feature but gives no layout guidance ([Workday docs](https://doc.workday.com/admin-guide/en-us/human-capital-management/recruiting/candidates/set-up-prospects-and-candidates/hdc1552497830785.html)).
- Secondary sources (resume-tool vendors) repeat the Greenhouse list for these systems, but none of it is first-party.

**Template rules that follow from this:**

- One column, with no tables or text boxes for layout.
- Contact details in the body, not in a header or footer.
- Real, selectable text with embedded fonts.
- Left-aligned, with no justify, no hyphenation and no letter-spacing.
- Standard headings: Summary, Experience, Education, Skills, Projects, Certifications.
- The same date format throughout.
- No icons or images.
- Offer both PDF and DOCX, since Greenhouse takes both.

The generated files above meet every rule.

## Options at a glance

| Option                                                      | PDF | DOCX | Bundle cost on `/api`                            | Keeps User's layout | ATS-safe                            | Main risk                                                                 |
| ----------------------------------------------------------- | --- | ---- | ------------------------------------------------ | ------------------- | ----------------------------------- | ------------------------------------------------------------------------- |
| **A. Structured data → `docx` + `pdfkit`, server**          | yes | yes  | ~0.7 MB + `data.trie` & fonts via `includeFiles` | no (app template)   | yes, by construction                | Bundling pdfkit's data files; new structuring step                        |
| B. Structured data → `docx` + `@react-pdf/renderer`, server | yes | yes  | ~1.7 MB + same data files                        | no                  | yes, if justify and hyphenation off | Larger and slower cold import (172 ms); JSX in `core`                     |
| C. Same as A or B, rendered in the browser                  | yes | yes  | none (68 KB / 477 KB gzip lazy chunk)            | no                  | yes                                 | No server copy for the locked Resume sent; template must live in `shared` |
| D. Patch uploaded DOCX paragraphs in place                  | no  | yes  | ~0 (`fflate` already there)                      | yes                 | only as good as the User's layout   | Formatting inside edited paragraphs lost; DOCX uploads only               |
| E. HTML → PDF via headless Chromium                         | yes | no   | +76.5 MB package, ~1.6 GB memory advised         | no                  | yes                                 | Cold starts and memory on a shared function                               |
| F. Rebuild only from `ResumeParse` + Profile                | yes | yes  | as A                                             | no                  | yes                                 | No bullets or summary: a skeleton, not a Resume                           |

## Recommendation

1. **Store the Tailored Resume as structured data**: ordered sections, entries and verbatim lines, with Resume Changes applied to lines. Build it with one new structuring pass over `redacted_text`, where every kept line passes the existing `quoteAppears` check. Contact details are filled by code, never by the AI.
   - This is the only option that gives Resume Changes something precise to point at, and it reuses the honesty machinery already in `resume-parse.ts` and `verify-quote.ts`.
   - Before building it, prototype the structuring pass on real two-column and header-contact Resumes.
   - Also start reading DOCX headers and footers in `extract-text-worker.ts`.
2. **Render both formats on the server from that data (option A): `docx` for DOCX, `pdfkit` for PDF.**
   - They are the smallest and fastest of the options measured (227 KB and 470 KB bundled, under 70 ms to import), and both are MIT.
   - Embed one TTF font and ship `data.trie` through `includeFiles`. Check this on a preview deploy before the spec commits to it.
   - Use `@react-pdf/renderer` (option B) only if a JSX template is worth about 1 MB and about 100 ms more cold import. If it is chosen, turn off justify and hyphenation.
   - Render on demand. At Applied, render once and store the files in Blob as the locked Resume sent.
3. **Offer the in-place DOCX edit (option D) as an opt-in "keep my layout" download** for DOCX uploads only, in a later ticket.
   - Use paragraph-level replacement only. Refuse paragraphs that hold hyperlinks, fields, content controls or tracked changes.
   - Say plainly that the download is DOCX-only and keeps the User's layout's ATS problems.
   - Test it in Word or Google Docs first.
4. **Don't use Chromium-based rendering (option E)** on the shared Hobby function.

## Not verified, and how to check

- Whether pdfkit runs on Vercel with `includeFiles` alone, or must be marked `external`: deploy a preview with one test route.
- Cold-start cost on Vercel itself: every timing above is local.
- Whether Word and Google Docs open the paragraph-patched DOCX without a repair prompt.
- First-party ATS guidance beyond Greenhouse: Lever, Workday, iCIMS.
- What share of real Resumes come through the structuring pass with every line verified: measure with a prototype.
- The exact monthly free CPU and invocation allowance on Hobby.

## Sources

- Vercel, [Vercel Functions Limits](https://vercel.com/docs/functions/limitations) (updated 2026-08-24) and [Limits](https://vercel.com/docs/limits)
- npm registry metadata (`npm view`) for `docx`, `pdfkit`, `@react-pdf/renderer`, `pdfmake`, `jspdf`, `pdf-lib`, `docxtemplater`, `puppeteer-core`, `@sparticuz/chromium`
- `docx` 9.16.2 type documentation for `patchDocument` and `patchDetector` (`node_modules/docx/dist/index.d.ts`)
- react-pdf, [Fonts and hyphenation](https://react-pdf.org/fonts) and [Node API](https://react-pdf.org/node)
- Microsoft Learn, [Working with runs](https://learn.microsoft.com/en-us/office/open-xml/word/working-with-runs), quoting ISO/IEC 29500
- docxtemplater, [FAQ](https://docxtemplater.com/docs/faq/)
- Greenhouse, [Unsuccessful resume parse](https://support.greenhouse.io/hc/en-us/articles/200989175-Unsuccessful-resume-parse), [Supported file types](https://support.greenhouse.io/hc/en-us/articles/360052218132-Supported-file-types-for-resumes-and-cover-letters), and [Why didn't the candidate's resume import correctly?](https://support.greenhouse.io/hc/en-us/articles/200721684-Why-didn-t-the-candidate-s-resume-import-correctly)
- Textkernel, [Improving extraction from column resumes](https://textkernel.com/learn-support/blog/improving-extraction-from-column-resumes)
- Workday, [admin guide: resume parsing](https://doc.workday.com/admin-guide/en-us/human-capital-management/recruiting/candidates/set-up-prospects-and-candidates/hdc1552497830785.html)
- This repo at `5f15797`: the files listed under "What the repo has today"
