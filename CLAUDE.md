# Updated Job Search App

## Agent skills

### Issue tracker

Issues and the wayfinder map live in GitHub Issues on anth0n7/updated-job-search-app, via the `gh` CLI. See `docs/agents/issue-tracker.md`.

### Domain docs

`GLOSSARY.md` holds the domain words and `docs/adr` the decisions. `docs/agents/domain.md` says when to read each.

### Running, testing, databases and deploys

`docs/deploy.md`. Read it before running `npm run db:migrate`: in this checkout, `.env` points at the shared Neon `ardua-dev` database. To try a script on a throwaway database, run `npm run db:scratch -- <command>`.

`npm run proof` runs every check. Its raw output for a commit is in `proof/<commit hash>.log`.

### Reviewing code

Review diffs against `CODING_STANDARDS.md`.

### UI work

Match the polished screens on the `prototype/phase1-screens` branch (`prototype/ardua/src`). For PR screenshots, see `docs/agents/pr-screenshots.md`.
