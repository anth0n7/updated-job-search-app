// Vercel Function entry: every /api/* request is rewritten here (see vercel.json).
// The build bundles the Express app into packages/api/dist (scripts/bundle-api.mjs).
export { default } from "../packages/api/dist/vercel.js";
