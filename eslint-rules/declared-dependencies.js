// Flags an import of a package that the importing file's own packages/<name>/package.json doesn't
// list. npm workspaces install everything into one shared node_modules, so an undeclared import
// still works locally, and breaks only when the listing package drops it or this one is deployed
// alone. Test tooling (vitest, Playwright, ...) is declared once in the root package.json, so the
// root's devDependencies count too.
import fs from "node:fs";
import { builtinModules } from "node:module";
import path from "node:path";

const BUILTINS = new Set(builtinModules);

const cache = new Map();
function declared(packageJsonPath) {
  if (!cache.has(packageJsonPath)) {
    const json = JSON.parse(fs.readFileSync(packageJsonPath, "utf8"));
    cache.set(
      packageJsonPath,
      new Set(Object.keys({ ...json.dependencies, ...json.devDependencies, ...json.peerDependencies })),
    );
  }
  return cache.get(packageJsonPath);
}

// "zod/mini" → "zod", "@ardua/core/schema" → "@ardua/core". Null for relative paths, path
// aliases ("@/lib/utils") and Node built-ins.
function packageName(source) {
  if (source.startsWith(".") || source.startsWith("/") || source.startsWith("@/")) return null;
  if (source.startsWith("node:")) return null;
  const parts = source.split("/");
  const name = source.startsWith("@") ? parts.slice(0, 2).join("/") : parts[0];
  return BUILTINS.has(name) ? null : name;
}

export default {
  meta: {
    type: "problem",
    docs: { description: "Import only packages the importing package's package.json lists." },
    schema: [],
  },
  create(context) {
    const root = context.cwd;
    const relative = path.relative(root, context.physicalFilename ?? context.filename);
    const match = relative
      .split(path.sep)
      .join("/")
      .match(/^packages\/([^/]+)\//);
    if (!match) return {};
    const own = path.join(root, "packages", match[1], "package.json");
    const allowed = new Set([...declared(own), ...declared(path.join(root, "package.json"))]);

    function check(sourceNode) {
      if (sourceNode?.type !== "Literal" || typeof sourceNode.value !== "string") return;
      const name = packageName(sourceNode.value);
      if (name === null || allowed.has(name)) return;
      context.report({
        node: sourceNode,
        message: `"${name}" isn't listed in packages/${match[1]}/package.json. Add it there (npm install ${name} -w packages/${match[1]}), at the version the rest of the repo uses.`,
      });
    }

    return {
      ImportDeclaration: (node) => check(node.source),
      ExportNamedDeclaration: (node) => check(node.source),
      ExportAllDeclaration: (node) => check(node.source),
      ImportExpression: (node) => check(node.source),
    };
  },
};
