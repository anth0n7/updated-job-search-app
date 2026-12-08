// Flags words GLOSSARY.md says to avoid when they appear in text a person sees: JSX text, text
// attributes (aria-label, title, ...), `label` / `title` / `description` strings, and any other
// string that reads like a sentence (it has a space and a capital letter), wherever it is held:
// a constant, a function argument, a ternary. Code names, comments, paths and class names are
// left to review: "job" is the right word in `jobId` or `/api/job-listings`.
import fs from "node:fs";

const TEXT_ATTRIBUTES = new Set(["aria-label", "title", "placeholder", "alt", "label", "description"]);
const TEXT_PROPERTIES = new Set(["label", "title", "description"]);
// Parents whose string is a module path or a type, never text on screen.
const NOT_TEXT_PARENTS = new Set([
  "ImportDeclaration",
  "ExportNamedDeclaration",
  "ExportAllDeclaration",
  "ImportExpression",
  "TSLiteralType",
  "TSExternalModuleReference",
]);
// Test names describe behaviour to developers; they aren't on screen.
const TEST_FUNCTIONS = new Set(["describe", "it", "test"]);
const looksLikeSentence = (text) => /\s/.test(text.trim()) && /[A-Z]/.test(text);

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

    const propertyKey = (node) => (node.key.type === "Identifier" ? node.key.name : node.key.value);

    // it(...), it.each(...)(...), describe.skip(...) and the like.
    function isTestFunction(callee) {
      if (callee.type === "Identifier") return TEST_FUNCTIONS.has(callee.name);
      if (callee.type === "MemberExpression") return isTestFunction(callee.object);
      if (callee.type === "CallExpression") return isTestFunction(callee.callee);
      return false;
    }

    // Strings the JSXAttribute and Property visitors below already decide on, or that are paths
    // and types rather than text.
    function handledElsewhere(node) {
      const parent = node.parent;
      if (NOT_TEXT_PARENTS.has(parent.type) || parent.type === "JSXAttribute") return true;
      if (parent.type === "JSXExpressionContainer" && parent.parent.type === "JSXAttribute") return true;
      if (parent.type === "CallExpression" && isTestFunction(parent.callee)) return true;
      if (parent.type === "Property") return parent.key === node || TEXT_PROPERTIES.has(propertyKey(parent));
      return false;
    }

    function checkSentence(node) {
      if (handledElsewhere(node)) return;
      const text = stringValue(node);
      if (text !== null && looksLikeSentence(text)) check(node, text);
    }

    return {
      Literal: checkSentence,
      TemplateLiteral: checkSentence,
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
        if (!TEXT_PROPERTIES.has(propertyKey(node))) return;
        const text = stringValue(node.value);
        if (text !== null) check(node, text);
      },
    };
  },
};
