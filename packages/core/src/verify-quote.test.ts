// Ported from the prototype's stress test (prototype/match-scoring): quotes taken from real-looking
// text, then reformatted (must be found) or altered (must not be).
import { describe, expect, it } from "vitest";
import { SAMPLE_JOB_LISTINGS } from "./demo-seed/sample-job-listings.ts";
import { RESUME_REDACTED_TEXT } from "./demo-seed/sample-user.ts";
import { quoteAppears } from "./verify-quote.ts";

const TEXT = `You'll build data-driven tools for our 24/7 dispatch team, using C++ and Node.js.
• 3+ years of full-stack experience, or equivalent
• Salary: $82,000–$95,000; 10% bonus
Research &amp; development back-
ground is a plus. We don't offer sponsorship.`;

describe("a quote that is in the text", () => {
  it.each([
    ["exact", "full-stack experience, or equivalent"],
    ["capitals", "FULL-STACK EXPERIENCE"],
    ["curly apostrophe", "You’ll build data-driven tools"],
    ["curly quotes around it", "“data-driven tools”"],
    ["a bullet in front", "• 3+ years of full-stack experience"],
    ["line breaks and extra spaces", "build\n  data-driven   tools"],
    ["an en dash for a hyphen", "data–driven tools"],
    ["a full stop at the end", "full-stack experience, or equivalent."],
    ["an ellipsis leaving out the middle", "build data-driven tools ... using C++ and Node.js"],
    ["bold markdown", "**data-driven tools**"],
    ["words run together", "full-stackexperience,orequivalent"],
    ["a word split across lines", "development background is a plus"],
    ["an HTML entity", "Research & development"],
    ["numbers and symbols", "$82,000–$95,000"],
    ["one whole word", "Node.js"],
  ])("is found: %s", (_how, quote) => {
    expect(quoteAppears(quote, TEXT)).toBe(true);
  });
});

describe("a quote that isn't in the text", () => {
  it.each([
    ["a changed number", "5+ years of full-stack experience"],
    ["an added not", "You'll not build data-driven tools"],
    ["a swapped word", "using C++ and Kubernetes"],
    ["part of a word", "patch team"],
    ["a different language", "using C# and Node.js"],
    ["words in another order", "tools data-driven build"],
    ["an ellipsis with one made-up part", "build data-driven tools ... using Rust"],
    ["a dropped n't", "We do offer sponsorship"],
    ["the end of a longer word, spaces removed", "tack experience, or equivalent"],
    ["a number missing its first digit", "+ years of full-stack experience"],
    ["empty", ""],
    ["only punctuation", "..."],
  ])("is not found: %s", (_how, quote) => {
    expect(quoteAppears(quote, TEXT)).toBe(false);
  });
});

// Each differs from the text only inside a word or number, which ignoring spaces must not hide.
it.each([
  ["5+ years of experience", "15+ years of experience required"],
  ["15 years of experience", "1.5 years of experience required"],
  ["authorized to work here", "You are unauthorized to work here"],
  ["must be authorized to work", "must be authorized to workshop"],
  ["1 02 years of experience", "10 2 years of experience"],
])("%j isn't a quote from %j", (quote, text) => {
  expect(quoteAppears(quote, text)).toBe(false);
});

describe("every stretch of sample text", () => {
  const texts = [RESUME_REDACTED_TEXT, ...Object.values(SAMPLE_JOB_LISTINGS).map((l) => l.description)];
  const stretches = texts.flatMap((text) => {
    const words = text.split(/\s+/);
    const out: { quote: string[]; text: string }[] = [];
    for (let i = 0; i + 10 <= words.length; i += 5) out.push({ quote: words.slice(i, i + 10), text });
    return out;
  });

  it.each<[string, (words: string[]) => string]>([
    ["as it is", (w) => w.join(" ")],
    ["in capitals", (w) => w.join(" ").toUpperCase()],
    ["across lines", (w) => w.join("\n  ")],
    ["with a bullet", (w) => `• ${w.join(" ")}`],
    ["with an ellipsis", (w) => `${w.slice(0, 4).join(" ")} … ${w.slice(6).join(" ")}`],
  ])("is found %s", (_how, reformat) => {
    expect(stretches.length).toBeGreaterThan(50);
    expect(stretches.filter((s) => !quoteAppears(reformat(s.quote), s.text))).toEqual([]);
  });

  it.each<[string, (words: string[]) => string]>([
    ["a word is swapped", (w) => w.with(5, "kubernetes").join(" ")],
    ["a word is added", (w) => w.toSpliced(4, 0, "never").join(" ")],
  ])("is not found when %s", (_how, alter) => {
    expect(stretches.filter((s) => quoteAppears(alter(s.quote), s.text))).toEqual([]);
  });
});
