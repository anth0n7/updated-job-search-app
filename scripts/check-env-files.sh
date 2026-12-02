#!/usr/bin/env bash
# Env files hold database passwords. Fails unless .env.example is the only env
# file git tracks, and it is still tracked (a stray .gitignore line can hide it).
set -euo pipefail

if ! git ls-files --error-unmatch .env.example >/dev/null 2>&1 || git check-ignore -q --no-index .env.example; then
  echo "check-env-files: .env.example must be tracked and not ignored by .gitignore." >&2
  exit 1
fi

tracked=$(git ls-files --cached -- '.env*' '**/.env*' | grep -vx '.env.example' || true)
if [ -n "$tracked" ]; then
  echo "check-env-files: these env files must not be committed:" >&2
  echo "$tracked" >&2
  exit 1
fi
