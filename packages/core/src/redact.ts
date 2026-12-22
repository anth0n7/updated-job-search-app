// Takes the contact details we can detect out of a Resume, before any AI sees it: emails, phone
// numbers, URLs, street addresses, and the account holder's name. City and state stay, since Matches
// need them.
export function redactContactDetails(text: string, holderName: string): string {
  // Emails and URLs go first: they can hold a name or a number.
  const redacted = text
    .replace(EMAIL, "[EMAIL]")
    .replace(SPELLED_EMAIL, "[EMAIL]")
    .replace(URL_WITH_PATH, "[URL]")
    .replace(DOMAIN, (domain) => (NOT_URLS.has(domain.toLowerCase()) ? domain : "[URL]"))
    .replace(PHONE, "[PHONE]")
    .replace(INTERNATIONAL_PHONE, "[PHONE]")
    .replace(PO_BOX, "[ADDRESS]")
    .replace(NUMBERED_ROAD, "[ADDRESS]")
    .replace(STREET, "[ADDRESS]")
    .replace(ZIP, "[ZIP]");
  return redactName(redacted, holderName);
}

// A saved Resume's redacted copy, as it may be shown or sent. It's redacted again, since it may have been
// saved before a pattern here was fixed.
export function savedRedactedText(resume: { redactedText: string }, holderName: string): string {
  return redactContactDetails(resume.redactedText, holderName);
}

const EMAIL = /[\w.+%-]+@[\w-]+(?:\.[\w-]+)+/g;
const SPELLED_EMAIL = /[\w.+-]+ ?[[(] ?at ?[\])] ?[\w-]+(?: ?(?:\.|[[(] ?dot ?[\])]) ?[\w-]+)+/gi;

const TOP_LEVEL =
  "com|org|net|io|dev|me|co|us|edu|gov|app|ai|info|biz|tech|site|xyz|online|page|link|ly|design|art|studio|example";
// Starts with http or www, or goes on past the domain. A hyphen or slash at a line's end carries on.
const URL_WITH_PATH = new RegExp(
  `(?:https?://|\\bwww\\.|\\b(?:[a-z0-9-]+\\.)+(?:${TOP_LEVEL})/)(?:[^\\s|,;<>()]*[-/]\\n)?[^\\s|,;<>()]*[^\\s|,;<>().]`,
  "gi",
);
const DOMAIN = new RegExp(`\\b(?:[a-z0-9-]+\\.)+(?:${TOP_LEVEL})\\b(?![./\\w-])`, "gi");
// Skills and employers that look like web addresses.
const NOT_URLS = new Set([
  "asp.net",
  "ado.net",
  "vb.net",
  "ml.net",
  "socket.io",
  "draw.io",
  "amazon.com",
  "booking.com",
  "cars.com",
  "monday.com",
  "salesforce.com",
]);

const GAP = "[^\\S\\n]?[-.–—·]?[^\\S\\n]?";
const EXTENSION = "(?:,?[^\\S\\n]*(?:x|ext\\.?|extension)[^\\S\\n]*\\d{1,6})?";
const PHONE = new RegExp(
  `(?<![\\d$.-])(?:\\+?1${GAP})?(?:\\(\\d{3}\\)|\\d{3})${GAP}\\d{3}${GAP}\\d{4}(?!\\d)${EXTENSION}`,
  "gi",
);
const INTERNATIONAL_PHONE = /\+\d(?:[ ().-]?\d){7,14}/g;

const PO_BOX = /\bP\.? ?O\.? ?Box \d+/gi;
const CAPITALIZED = "(?:[A-Z][\\w'’-]*\\.?|\\d{1,3}(?:st|nd|rd|th|ST|ND|RD|TH))";
const STREET_TYPE =
  "(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|boulevard|blvd|way|place|pl|terrace|ter|circle|cir|parkway|pkwy|highway|hwy|trail|trl|loop|square|sq|pike|alley|row)";
const UNIT = "(?:,? (?:[Aa]pt|APT|[Uu]nit|UNIT|[Ss]uite|SUITE|[Ss]te|STE|#)\\.? ?#?[\\w-]+)?";
// "12 Oak Lane", but not "20 Accounts Across St. Louis" or "2022 Food Drive".
const STREET = new RegExp(
  `\\b\\d{1,6}[A-Z]? (?:${CAPITALIZED} ){1,4}?(?<!(?:Food|Blood|Toy|Coat|Book|Clothing|Fund|Hard|Pledge) )` +
    `(?:${anyCase(STREET_TYPE)})\\b(?!\\.? (?:Louis|Paul|Petersburg|Joseph|Charles|Cloud|George|Augustine|Jude|Vincent|Francis|Mary)\\b)\\.?${UNIT}`,
  "g",
);
const NUMBERED_ROAD =
  /\b\d{1,6} (?:(?:county|state|us|u\.s\.|farm|old) )?(?:road|route|rd|rte|highway|hwy) \d{1,5}\b/gi;
const ZIP = /(?<=\b[A-Z]{2},? )\d{5}(?:-\d{4})?\b/g;

// The same pattern, matching either case, for a pattern whose other parts mind theirs.
function anyCase(pattern: string): string {
  return pattern.replace(/[a-z]/g, (letter) => `[${letter}${letter.toUpperCase()}]`);
}

const NOT_NAMES = new Set(["dr", "mr", "mrs", "ms", "jr", "sr", "ii", "iii", "iv", "phd", "md", "rn", "cpa"]);

// The same text without accents, letter for letter, so places in one are places in the other.
const withoutAccents = (text: string) => text.replace(/[À-ɏ]/g, (letter) => letter.normalize("NFD")[0]!);

// Takes out the whole name, and the line at the top that gives it some other way ("Katie" for
// "Katherine"). A first or last name alone stays elsewhere: it may be a word the Resume needs, as in
// "Cook" or "Baker".
function redactName(text: string, holderName: string): string {
  const parts = withoutAccents(holderName.normalize("NFC"))
    .toLowerCase()
    .split(/[\s,]+/)
    .map((part) => part.replace(/\.$/, ""))
    .filter((part) => /\p{L}/u.test(part) && !NOT_NAMES.has(part));
  if (parts.length === 0) return text;

  // A name may be set with a space between its letters.
  const spelled = (part: string) =>
    [...part].map((c) => (/['’]/.test(c) ? "['’]?" : c.replace(/[^\p{L}\p{N}]/gu, "\\$&"))).join(" ?");
  const word = "[\\p{L}.'’-]+";
  const first = spelled(parts[0]!);
  const last = spelled(parts.at(-1)!);
  const patterns = [parts.map(spelled).join("\\s+")];
  if (parts.length > 1) {
    patterns.push(`${first}(?: ${word}){0,2}\\s+${last}`, `${last}, ?${first}(?: \\p{L}\\.)?`);
  }
  let redacted = text;
  for (const pattern of patterns) {
    const name = new RegExp(`(?<![\\p{L}\\p{N}])(?:${pattern})(?![\\p{L}\\p{N}])`, "giu");
    redacted = replaceWhere(redacted, withoutAccents(redacted), name);
  }
  return redactNameLine(redacted, parts);
}

// Replaces what the pattern finds in `searched`, in the text it was made from.
function replaceWhere(text: string, searched: string, pattern: RegExp): string {
  let out = "";
  let from = 0;
  for (const found of searched.matchAll(pattern)) {
    out += text.slice(from, found.index) + "[NAME]";
    from = found.index + found[0].length;
  }
  return out + text.slice(from);
}

const NAME_LINES = 6;

// Near the top, a short line of nothing but words, holding part of the name, is the name.
function redactNameLine(text: string, parts: string[]): string {
  const lines = text.split("\n");
  if (lines.some((line) => line.includes("[NAME]"))) return text;
  const at = lines.slice(0, NAME_LINES).findIndex((line) => {
    const words =
      withoutAccents(line)
        .toLowerCase()
        .match(/[\p{L}'’-]+/gu) ?? [];
    return /^[\p{L}\s.,'’-]+$/u.test(line) && words.length <= 4 && words.some((w) => parts.includes(w));
  });
  if (at === -1) return text;
  return lines.map((line, i) => (i === at ? "[NAME]" : line)).join("\n");
}
