// Whether a quote the AI gave really appears in the text it was taken from, ignoring formatting
// (capitals, punctuation, spacing, line breaks, HTML entities) but not wording. A quote may leave
// out a middle part with an ellipsis; every part it keeps must appear.

// Text reduced to its words: what's left is the same however it was formatted. Keeps the symbols
// that change meaning: C++, C#, Node.js, 10%, $82.
function words(text: string): string {
  return text
    .normalize("NFKC")
    .replace(/&(nbsp|amp|lt|gt|quot|#39);/g, " ")
    .replace(/(\w)-\s*\n\s*(\w)/g, "$1$2") // a word split across lines
    .toLowerCase()
    .replace(/[’‘']/g, "")
    .replace(/[^\p{L}\p{N}+#.%$]+/gu, " ")
    .replace(/\.(?=\s|$)/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const withoutSpaces = (text: string) => words(text).replace(/[ .]/g, "");

// Long enough that finding it with the spaces removed can't be a coincidence.
const MIN_RUN_TOGETHER = 12;

export function quoteAppears(quote: string, text: string): boolean {
  const parts = quote.split(/\.\.\.|…/).filter((part) => words(part));
  if (parts.length === 0) return false;
  const textWords = ` ${words(text)} `;
  const textRunTogether = withoutSpaces(text);
  const wholeWords = parts.every((part) => textWords.includes(` ${words(part)} `));
  // Text extraction sometimes loses spaces, so a long part may also match run together.
  const runTogether = () =>
    parts.every((part) => {
      const p = withoutSpaces(part);
      return p.length >= MIN_RUN_TOGETHER && textRunTogether.includes(p);
    });
  return wholeWords || runTogether();
}
