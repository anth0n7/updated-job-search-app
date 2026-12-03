// Flags words GLOSSARY.md says to avoid when they appear in text a person sees: JSX text, text
// attributes (aria-label, title, ...), and `label` / `title` / `description` strings. Code names
// and comments are left to review: "job" is the right word in `jobId` or `/api/job-listings`.
import fs from "node:fs";

const TEXT_ATTRIBUTES = new Set(["aria-label", "title", "placeholder", "alt", "label", "description"]);
const TEXT_PROPERTIES = new Set(["label", "title", "description"]);

const escape = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const wordPattern = (phrase) => new RegExp(`\\b${escape(phrase)}(?:s|es)?\\b`, "gi");

// Reads "**Term**:" entries and their "_Avoid_:" lines.
function readGlossary(file) {
  const terms = [];
  const avoid = [];
  let term = null;
  for (const line of fs.readFileSync(file, "utf8").split("\n")) {
    const heading = line.match(/^\*\*(.+?)\*\*:/);
    if (heading) term = heading[1];
    const avoidLine = line.match(/^_Avoid_:\s*(.+)$/);
    if (avoidLine && term) {
      terms.push(term);
      for (const word of avoidLine[1].split(",")) avoid.push({ word: word.trim(), term });
    }
  }
  return { terms, avoid };
}

export default {
  meta: {
    type: "suggestion",
    docs: { description: "Use GLOSSARY.md terms in text people see." },
    schema: [
      {
        type: "object",
        properties: {
          glossary: { type: "string" },
          allow: { type: "array", items: { type: "string" } },
        },
        required: ["glossary"],
        additionalProperties: false,
      },
    ],
  },
  create(context) {
    const { glossary, allow = [] } = context.options[0];
    const { terms, avoid } = readGlossary(glossary);
    const termPatterns = terms.map(wordPattern);
    // Longest first, so "Jobs feed" is blanked before "Jobs".
    const allowedPatterns = [...allow]
      .sort((a, b) => b.length - a.length)
      .map((phrase) => new RegExp(`\\b${escape(phrase)}\\b`, "g"));

    function check(node, text) {
      const trimmed = text.trim();
      if (!trimmed) return;
      // Blank out allowed phrases (case-sensitive) and the glossary's own terms first, so
      // "Job Listing" doesn't trip on "job".
      let rest = trimmed;
      for (const pattern of [...allowedPatterns, ...termPatterns]) rest = rest.replace(pattern, " ");
      for (const { word, term } of avoid) {
        if (wordPattern(word).test(rest)) {
          context.report({
            node,
            message: `GLOSSARY.md: say "${term}", not "${word}" ("${trimmed}"). Allowed phrases live in eslint.config.js.`,
          });
        }
      }
    }

    const stringValue = (node) =>
      node?.type === "Literal" && typeof node.value === "string"
        ? node.value
        : node?.type === "TemplateLiteral"
          ? node.quasis.map((q) => q.value.cooked).join(" ")
          : null;

    return {
      JSXText(node) {
        check(node, node.value);
      },
      JSXAttribute(node) {
        if (!TEXT_ATTRIBUTES.has(node.name.name)) return;
        const value = node.value?.type === "JSXExpressionContainer" ? node.value.expression : node.value;
        const text = stringValue(value);
        if (text !== null) check(node, text);
      },
      Property(node) {
        const key = node.key.type === "Identifier" ? node.key.name : node.key.value;
        if (!TEXT_PROPERTIES.has(key)) return;
        const text = stringValue(node.value);
        if (text !== null) check(node, text);
      },
    };
  },
};
