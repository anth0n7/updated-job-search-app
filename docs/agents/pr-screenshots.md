# Screenshots in pull requests

A change that shows on screen gets screenshots in its PR body (the Evidence section).

1. `npm run screenshots` builds the app, starts it on a throwaway database, and saves the main views
   to `screenshots/` (git-ignored): signed out, each Jobs tab in light and dark, a job card
   close-up, and a phone layout. Set `SCREENSHOT_DIR` to save elsewhere. The views live in
   `e2e/screenshots/views.shots.ts`; add a view there when a PR adds a screen. Use `shoot` (the
   visible screen) to show layout, and `shootElement` for a close-up of one part.
2. Look at every image before using it.
3. `scripts/push-pr-screenshots.sh <pr-number> <image>...` commits the images to the `pr-assets`
   branch under `pr-<number>/` and prints an `<img>` tag for each. It needs the PR number, so open
   the PR with a stub body first. Paste the tags into the PR body and set it with
   `gh api --method PATCH repos/{owner}/{repo}/pulls/<number> -F body=@<file>`. (`gh pr edit`
   fails in this repo: it trips over GitHub retiring classic Projects.)

`pr-assets` holds only images, is never merged, and must not be deleted: PR bodies load their images
from it. The repo is private, so the images show only to people with access.
