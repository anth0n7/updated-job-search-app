// Bundles the Express app and the workspace packages it uses into one file,
// packages/api/dist/vercel.js, which api/index.js hands to Vercel as the /api function.
import { build } from "esbuild";

await build({
  entryPoints: ["packages/api/src/vercel.ts"],
  outfile: "packages/api/dist/vercel.js",
  bundle: true,
  platform: "node",
  target: "node22",
  format: "esm",
  sourcemap: true,
  // pg's optional native driver is never installed.
  external: ["pg-native"],
  // Bundled CommonJS dependencies (express, pg) still call require().
  banner: {
    js: "import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);",
  },
  logLevel: "warning",
});
