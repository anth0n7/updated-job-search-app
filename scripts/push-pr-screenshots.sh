#!/usr/bin/env bash
# Publishes screenshots for a pull request to the image-only `pr-assets` branch
# (folder pr-<number>/) and prints Markdown to paste into the PR body.
# Usage: scripts/push-pr-screenshots.sh <pr-number> <image>...
set -euo pipefail

pr="${1:?usage: scripts/push-pr-screenshots.sh <pr-number> <image>...}"
shift
[ "$#" -gt 0 ] || { echo "No images given." >&2; exit 1; }

repo="$(gh repo view --json nameWithOwner --jq .nameWithOwner)"
index="$(mktemp)"
trap 'rm -f "$index"' EXIT

# Build on the existing branch so earlier PRs' images stay reachable.
parent=""
if git fetch -q origin pr-assets 2>/dev/null; then
  parent="$(git rev-parse FETCH_HEAD)"
  GIT_INDEX_FILE="$index" git read-tree "$parent"
else
  rm -f "$index"
fi

for file in "$@"; do
  blob="$(git hash-object -w "$file")"
  GIT_INDEX_FILE="$index" git update-index --add --cacheinfo "100644,${blob},pr-${pr}/$(basename "$file")"
done

tree="$(GIT_INDEX_FILE="$index" git write-tree)"
commit="$(echo "Screenshots for PR #${pr}" | git commit-tree "$tree" ${parent:+-p "$parent"})"
git push -q origin "${commit}:refs/heads/pr-assets"

for file in "$@"; do
  name="$(basename "$file")"
  echo "<img src=\"https://github.com/${repo}/blob/pr-assets/pr-${pr}/${name}?raw=true\" width=\"420\" alt=\"${name%.*}\">"
done
