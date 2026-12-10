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

// The words run together, and where in that each word starts and ends. Digits stay apart, so "1.5"
// and "1 5" never become 15.
function runTogether(text: string) {
  let joined = "";
  const starts = new Set<number>();
  const ends = new Set<number>();
  for (const word of words(text)
    .replace(/(?<!\d)\.|\.(?!\d)/g, " ")
    .split(/ +/)) {
    if (/\d$/.test(joined) && /^\d/.test(word)) joined += " ";
    starts.add(joined.length);
    joined += word;
    ends.add(joined.length);
  }
  return { joined, starts, ends };
}

// Long enough that finding it with the spaces removed can't be a coincidence.
const MIN_RUN_TOGETHER = 12;

// Whether the quote is in the text once spaces are ignored, starting and ending where words do, so
// "authorized" isn't found in "unauthorized".
function appearsRunTogether(quote: string, text: ReturnType<typeof runTogether>): boolean {
  const q = runTogether(quote).joined;
  if (q.length < MIN_RUN_TOGETHER) return false;
  for (let at = text.joined.indexOf(q); at !== -1; at = text.joined.indexOf(q, at + 1)) {
    if (text.starts.has(at) && text.ends.has(at + q.length)) return true;
  }
  return false;
}

export function quoteAppears(quote: string, text: string): boolean {
  const parts = quote.split(/\.\.\.|…/).filter((part) => words(part));
  if (parts.length === 0) return false;
  const textWords = ` ${words(text)} `;
  if (parts.every((part) => textWords.includes(` ${words(part)} `))) return true;
  // Text extraction sometimes loses spaces, so a long part may also match run together.
  const textRunTogether = runTogether(text);
  return parts.every((part) => appearsRunTogether(part, textRunTogether));
}
