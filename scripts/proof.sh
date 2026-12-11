#!/usr/bin/env bash
# `npm run proof`: runs every check on this checkout, carrying on past a failure, and exits non-zero
# if any failed. Raw output goes to proof/<commit hash>.log (gitignored), so another session can read
# what ran instead of running it again. The log says if the checkout had uncommitted changes.
set -uo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.." || exit 1

# Plain text: the log is for reading, not for a terminal.
export NO_COLOR=1
unset FORCE_COLOR

steps=(
  "lint|npm run lint"
  "format:check|npm run format:check"
  "typecheck|npm run typecheck"
  "unit and integration tests|npm test"
  "check:env-files|npm run check:env-files"
  "build|node scripts/bundle-api.mjs && npm run build"
  "e2e|npm run test:e2e"
  "screenshots|npm run screenshots"
)

commit="$(git rev-parse HEAD)" || exit 1
changes() { git status --porcelain; }
changes_before="$(changes)"
mkdir -p proof || exit 1
log="$PWD/proof/$commit.log"

{
  echo "Proof of commit $commit ($(git log -1 --format=%s))"
  echo "Started $(date -Iseconds)"
  if [ -n "$changes_before" ]; then
    echo "Working tree: DIRTY. This is not proof of the commit alone; uncommitted changes:"
    echo "$changes_before"
  else
    echo "Working tree: clean"
  fi
} >"$log" || exit 1

failed=0
results=()
for step in "${steps[@]}"; do
  name="${step%%|*}"
  command="${step#*|}"
  echo "proof: $name..."
  printf '\n===== %s: %s\n' "$name" "$command" >>"$log"
  start=$SECONDS
  bash -c "$command" >>"$log" 2>&1 </dev/null
  code=$?
  if [ "$code" -eq 0 ]; then result="pass"; else result="FAIL (exit $code)"; failed=$((failed + 1)); fi
  results+=("$(printf '  %-28s %s, %ds' "$name" "$result" $((SECONDS - start)))")
done

# Files edited, or a commit made, during the run: the steps didn't all check the same code.
moved=""
if [ "$(git rev-parse HEAD)" != "$commit" ] || [ "$(changes)" != "$changes_before" ]; then
  moved="The checkout CHANGED while this ran, so run it again."
  failed=$((failed + 1))
fi

{
  echo
  echo "===== Summary"
  echo "Commit $commit"
  if [ -n "$changes_before" ]; then echo "Working tree: DIRTY (listed in the log)"; else echo "Working tree: clean"; fi
  printf '%s\n' "${results[@]}"
  if [ -n "$moved" ]; then echo "$moved"; fi
  if [ "$failed" -eq 0 ]; then echo "PASS: every check passed"; else echo "FAIL: $failed failed"; fi
} | tee -a "$log"
echo "Raw output: $log"

[ "$failed" -eq 0 ]
