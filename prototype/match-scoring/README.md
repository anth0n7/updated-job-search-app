# PROTOTYPE: How is a Match scored? (throwaway, never merge)

- `label.mjs`: Haiku checklist with quotes, then fixed label rules.
- `verify.mjs` / `verify-test.mjs`: quote check that ignores formatting, and its stress test.

Needs `ANTHROPIC_API_KEY` in `.env`, plus git-ignored `private/listings.json`, `private/profile.json`, and `private/resume.txt`.
From the repo root: `npm i --prefix prototype/match-scoring`, then `node --env-file=.env prototype/match-scoring/label.mjs`.

Not built: retry of failed quotes, "Couldn't verify" and "Check this" handling, the contradiction check, Loose Match, filters.
The location wording in the prompt was shortened after the last run (it named a US state).
