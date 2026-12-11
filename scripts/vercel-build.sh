#!/usr/bin/env bash
# Vercel build: apply migrations first, so a failed migration fails the build
# and the previous deployment stays live. `set -e` makes any failure stop here.
set -euo pipefail

# Only production migrates. Previews share the development Neon project, so an
# unmerged branch must not change it for everyone; CI migrates it after a merge.
if [ "${VERCEL_ENV:-}" = "production" ]; then
  npm run db:migrate
else
  echo "Not a production build; skipping migrations."
fi

node scripts/bundle-api.mjs
npm run build
