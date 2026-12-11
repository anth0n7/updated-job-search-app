// Bundles the Express app and the workspace packages it uses into packages/api/dist/vercel.js, which
// api/index.js hands to Vercel as the /api function, and beside it the worker that reads Resume files.
import { build } from "esbuild";

await build({
  entryPoints: ["packages/api/src/vercel.ts", "packages/core/src/extract-text-worker.ts"],
  outdir: "packages/api/dist",
  entryNames: "[name]",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  // pg's optional native driver is never installed.
  external: ["pg-native"],
  // Bundled CommonJS dependencies (express, pg) still call require().
  banner: {
    js: "import { createRequire as bannerCreateRequire } from 'node:module'; const require = bannerCreateRequire(import.meta.url);",
  },
  logLevel: "warning",
});
