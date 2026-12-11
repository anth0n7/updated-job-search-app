import { convert } from "html-to-text";

// Turning a Job Source's text into what's stored.

// A description's HTML as plain text, keeping its paragraphs and bullets.
export function htmlToText(html: string): string {
  const plain = { uppercase: false };
  return convert(html, {
    wordwrap: false,
    selectors: [
      { selector: "a", options: { ignoreHref: true } },
      { selector: "img", format: "skip" },
      { selector: "ul", options: { itemPrefix: "• " } },
      ...["h1", "h2", "h3", "h4", "h5", "h6", "table"].map((selector) => ({ selector, options: plain })),
    ],
  })
    .replaceAll("\0", "") // Postgres can't store it.
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const AMOUNT = String.raw`(?:US|CA|C)?\$\s?\d[\d,]*(?:\.\d+)?\s?[kK]?(?![\d\w])`;
const CURRENCY = String.raw`(?:\s*(?:USD|CAD)\b)?`;
const PERIOD = String.raw`(?:\s*(?:\/|per|an?)\s*(?:hour|hr|year|yr|annum)\b|\s*(?:annually|hourly)\b)`;
const NOT_MILLIONS = String.raw`(?!\s*(?:million|billion|[MB]\b|\+))`;
const RANGE = new RegExp(
  `${AMOUNT}${CURRENCY}\\s*(?:-|–|—|to|and)\\s*${AMOUNT}${CURRENCY}${NOT_MILLIONS}${PERIOD}?`,
);
const SINGLE = new RegExp(`${AMOUNT}${CURRENCY}${PERIOD}`);

// The salary a description states, in its own words, for display only: a range of dollars, or one
// amount by the hour or year. Null when it states none.
export function salaryIn(description: string | null): string | null {
  const stated = description?.match(RANGE)?.[0] ?? description?.match(SINGLE)?.[0];
  return stated ? stated.replace(/\s+/g, " ").trim() : null;
}
