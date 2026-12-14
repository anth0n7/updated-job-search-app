# Deploying Ardua

One Vercel Hobby project serves everything at one address: the React build from the CDN, and the
Express API as one function under `/api`. Postgres is on Neon Free.

> **Which database `.env` points at:** in the owner's checkout, `.env` holds the Neon **`ardua-dev`**
> URLs, not local Postgres. `npm run dev` and `npm run db:migrate` use `.env`, so `db:migrate` changes
> the shared development database. To try a script on a throwaway database instead, run
> `npm run db:scratch -- <command>` (for example `npm run db:scratch -- npm run job:hourly`): it
> creates and migrates one on `TEST_DATABASE_URL`, points both `DATABASE_URL` and
> `DATABASE_URL_UNPOOLED` at it, and drops it afterwards. `db:migrate` refuses to run when those two
> URLs point at different databases. Tests never use `.env`: they create throwaway databases on
> `TEST_DATABASE_URL` (local Postgres).

## How a deploy works

`vercel.json` runs `npm run vercel-build` (`scripts/vercel-build.sh`):

1. **Migrations.** On production builds only, `npm run db:migrate` applies the committed SQL in
   `packages/core/drizzle/` to `DATABASE_URL`. If a migration fails, the script exits non-zero, the
   build fails, and the previous deployment stays live.
2. **API bundle.** `scripts/bundle-api.mjs` bundles the Express app and the workspace packages into
   `packages/api/dist/vercel.js`, with the worker that reads Resume files beside it. The committed `api/index.js` re-exports it as the Vercel Function.
3. **Web build.** Vite builds `packages/web` into `packages/web/dist`.

Rewrites send `/api/*` to the function and every other path to `index.html`.

**Production logs** only go back about an hour on the Hobby plan; an older `--since` is refused.
`npx vercel logs --environment production --json` shows the events the app logs, such as
`company_find`. `npx vercel logs requests --environment production --json` shows every request's
path and status code.

Migrations are add-before-remove: add a column or table in one deploy, start using it, and remove the old
one in a later deploy. That way the code that's live during a migration still works.

## Databases

| Environment           | Database                                                  |
| --------------------- | --------------------------------------------------------- |
| Production            | Neon project `ardua-prod` (Neon Free, compute cap 0.5 CU) |
| Pull-request previews | Neon project `ardua-dev`, sample data only                |
| Local development     | local Postgres, or `ardua-dev`                            |
| Tests (CI and local)  | a throwaway database per test file, dropped afterwards    |

Previews share `ardua-dev` and do not migrate it, so an unmerged branch can't change it for everyone.
After a merge, CI's `migrate-dev` job applies new migrations to `ardua-dev`. Never point a preview at
production.

`migrate-dev` needs the repository secret `ARDUA_DEV_DATABASE_URL`: ardua-dev's **direct** URL. Without
it, the job does nothing and passes. Set it from a checkout whose `.env` points at `ardua-dev`:

```sh
grep "^DATABASE_URL_UNPOOLED=" .env | cut -d= -f2- | tr -d '"' | gh secret set ARDUA_DEV_DATABASE_URL
```

## One-time setup (CLI)

Run each step from the repo root. The owner only approves the browser sign-ins.

1. **Neon.** Sign in, create both projects (no payment card), and link this folder to `ardua-dev`:

   ```sh
   npx neon init                                                  # sign-in and agent tooling
   npx neon projects create --name ardua-prod --region-id aws-us-east-1
   npx neon link --project-name ardua-dev --region-id aws-us-east-1  # writes .neon (gitignored)
   npx neon deploy                                                # apply neon.ts, pull ardua-dev URLs into .env
   npx neon env pull --project-id <ardua-prod id> --branch production --file .env.production.local
   ```

   Then cap both projects' compute at 0.25–0.5 CU. The existing IDs are listed under "Neon CLI" below.

   `neon link --project-name` **creates** a project. Both projects exist now, so on another machine
   follow "Setting up another machine" below instead.

2. **Vercel.** Link the folder to the Hobby project `ardua` (framework "Other", Node.js 22.x;
   `vercel.json` sets the build commands):

   ```sh
   npx vercel link --project ardua
   ```

3. **Environment variables.** Read each value from the env files rather than pasting it:

   ```sh
   # Production: ardua-prod
   for v in DATABASE_URL DATABASE_URL_UNPOOLED; do
     grep "^$v=" .env.production.local | cut -d= -f2- | tr -d '"' |
       npx vercel env add "$v" --environment production --sensitive
   done
   # Preview: ardua-dev (repeat with `development` if needed)
   for v in DATABASE_URL DATABASE_URL_UNPOOLED; do
     grep "^$v=" .env | cut -d= -f2- | tr -d '"' | npx vercel env add "$v" --environment preview --sensitive
   done
   ```

   Each environment also needs its own `BETTER_AUTH_SECRET`, which signs session cookies. Generate a
   new one per environment and never reuse production's:

   ```sh
   for env in production preview; do
     openssl rand -base64 32 | tr -d '\n' | npx vercel env add BETTER_AUTH_SECRET --environment "$env" --sensitive
   done
   ```

   Production also needs `BETTER_AUTH_URL` (the production address, such as
   `https://ardua.vercel.app`) and the Google client from "Google sign-in" below. Previews need
   neither: they never offer Google sign-in.

   `ANTHROPIC_API_KEY` comes from the separate Anthropic organization (prepaid credits, auto-reload
   off, $6 monthly limit; see #14). Without it, Match scoring shows as paused and production logs
   `ai_scoring_not_configured`. `ANTHROPIC_DEMO_API_KEY` is optional: a key from a workspace with its
   own $1 limit, used for Demo Accounts' live Matches. Production gets its own key; development uses a second key from the same organization in `.env`. Tests never need one.

   `VITE_LOGO_DEV_TOKEN` (Logo.dev's publishable key) is optional and public: it is built into the
   web bundle. Without it, job cards show letter tiles.

   `DATABASE_URL` is the pooled URL (host ends in `-pooler`). `DATABASE_URL_UNPOOLED` is the direct
   URL, used only by migrations (`docs/adr/0002-pooled-pg-direct-url-migrations.md`).

4. **Deploy.** Push to `main`. The production build migrates `ardua-prod` and deploys. Previews sit
   behind Vercel's login; call one from the CLI with `npx vercel curl <preview-url>/api/job-listings`.

## Google sign-in

Real accounts sign in with Google through Better Auth; there are no passwords and no email. Only the
OAuth callback is mounted (`/api/auth/callback/google`); sign-in starts at `POST /api/sign-in/google`.

1. In the Google Cloud console (no payment card), create a project, set up the OAuth consent screen
   (External, scopes `openid`, `email`, `profile` only), and create an **OAuth client ID** of type
   "Web application" with these authorized redirect URIs:
   - `https://<production address>/api/auth/callback/google`
   - `http://localhost:5173/api/auth/callback/google`

   Then publish the app (Audience → Publish app) so anyone can sign in; in Testing, only listed test
   users can. Publishing needs the Branding page filled in: home page `https://<production address>`,
   privacy policy `https://<production address>/privacy`, and the production domain under authorized
   domains. Don't upload a logo: that sends the app to Google's brand review.

2. Add the client to production, reading each value rather than pasting it into a command:

   ```sh
   npx vercel env add GOOGLE_CLIENT_ID --environment production
   npx vercel env add GOOGLE_CLIENT_SECRET --environment production --sensitive
   npx vercel env add BETTER_AUTH_URL --environment production   # https://<production address>
   ```

   For local development, put the same three in `.env` (`BETTER_AUTH_URL=http://localhost:5173`).
   Without a client, the app offers only the demo and production logs `google_sign_in_not_configured`.
   If a local sign-in sometimes fails with `Failed to validate authorization code` and `ETIMEDOUT`, the
   machine has an IPv6 address that can't reach the internet (Tailscale gives one) and its IPv4
   connections to Google sometimes take over 250 ms, Node's limit per address. It's the machine, not
   the app, and production isn't affected. Try again, or run
   `NODE_OPTIONS=--no-network-family-autoselection npm run dev`, which waits for the connection.

Pull-request previews never offer Google sign-in, even if the variables are set (`googleFromEnv` in
`packages/api/src/auth.ts`); visitors there use the Demo Account. No login shortcut is ever deployed.

### Invites and disabled accounts

Only invited addresses can create an account, and Google must have verified the address. The invite
is checked once, when the account is first made; removing it later doesn't lock anyone out. Edit the
list with `npm run accounts`, which acts on `DATABASE_URL` (`.env`, so the development database):

```sh
npm run accounts -- invite friend@example.com    # capital letters don't matter
npm run accounts -- invites                      # list, with when each was used
npm run accounts -- uninvite friend@example.com
npm run accounts -- disable friend@example.com   # ends their sessions now and blocks sign-in
npm run accounts -- enable friend@example.com
npm run accounts -- ai-limit friend@example.com 2   # dollars of AI a month; new accounts get $1
npm run accounts -- owner you@example.com           # the owner's account: $3 a month
npm run accounts -- companies                    # Watched Companies that Users added
npm run accounts -- remove-company lever/acme    # stop watching one; its Job Listings close
```

For production, point it at `ardua-prod` for one command:

```sh
DATABASE_URL="$(grep '^DATABASE_URL=' .env.production.local | cut -d= -f2- | tr -d '"')" npm run accounts -- invite friend@example.com
```

Sessions last 30 days and renew with use; Sign out (Settings) deletes the session at once. Signing in
with Google from a Demo Account deletes the demo and carries nothing over.

## Resume files

Uploaded Resumes go to a **private** Vercel Blob store (free on Hobby). Until production has one, it
logs `resume_files_not_configured`, uploading a file says to paste the text instead, and everything
else works. The owner sets it up once:

1. In the Vercel dashboard, open the `ardua` project → Storage → Create Database → **Blob**. Choose
   **Private** access (it can't be changed later) and the region nearest the function and database
   (Washington, D.C., `iad1`). Name it `ardua-prod-resumes`.
2. When asked which environments to connect it to, tick **Production only**, so a preview can't reach
   real Resumes. Vercel adds `BLOB_READ_WRITE_TOKEN` to production. If it doesn't, copy the read-write
   token from the store's page and run
   `npx vercel env add BLOB_READ_WRITE_TOKEN --environment production --sensitive`.
3. Redeploy production: a deploy only sees the variables that existed when it was built.
4. Check it: sign in with a new invited account, upload a PDF, and find it under `resumes/` in the
   store's browser.

For local uploads, make a second private store, such as `ardua-dev-resumes`, connected to Development
only, and put its token in `.env` as `BLOB_READ_WRITE_TOKEN`. Never put production's there.

The store's files have no public address: the API checks that a Resume is the signed-in account's and
passes its file on. `vercel.json`'s `includeFiles` ships the worker that reads PDFs and Word files.

## Hourly job

`.github/workflows/hourly.yml` runs `npm run job:hourly` at minute 23 of every hour (and on demand
from the Actions tab). It deletes expired Demo Accounts with all their personal rows, demo IP
counts older than 48 hours, Resume files that couldn't be deleted when their Resume was, and Match
batches collected over 30 days ago. Then it
saves the Matches from finished batches, and sends more Job Listings to be scored. It acts on
production through the repository secret `DATABASE_URL` (ardua-prod's pooled URL):

```sh
grep "^DATABASE_URL=" .env.production.local | cut -d= -f2- | tr -d '"' | gh secret set DATABASE_URL
```

Once there's a Resume file store (above), also give it the store's read-write token, copied from its page
in Vercel: `gh secret set BLOB_READ_WRITE_TOKEN`. Without it, a run fails if files are waiting.

Scoring needs production's Anthropic key as a repository secret, which the fetch run uses too:
`gh secret set ANTHROPIC_API_KEY`. Without it, nothing is scored until a User opens it.

To run it locally against the development database: `npm run job:hourly`. On a throwaway database:
`npm run db:scratch -- npm run job:hourly`.

## Fetch run

`.github/workflows/fetch.yml` runs `npm run job:fetch` four times a day, at minute 17. It fetches
every active Watched Company's Job Listings into production, through the same `DATABASE_URL` secret
as the hourly job. Each run first adds any missing Watched Company from the seed list in
`packages/core/src/fetching/watched-companies.ts`. It also fetches Remotive and RemoteOK: Remotive asks for
at most four fetches a day, so don't run the workflow more often.

SmartRecruiters boards aren't fetched: its terms and its API's robots.txt rule out automated access
(checked December 11, 2026).

**The schedule is off until the owner turns it on.** The job is skipped unless the repository
variable `SCHEDULED_FETCH` is `on`. Run on demand from the Actions tab, it always fetches. To turn the
schedule on, once this code is deployed (the deploy migrates production) and the repository is public:

```sh
gh variable set SCHEDULED_FETCH --body on     # and to turn it off again: --body off
```

A run goes red, and GitHub emails the owner, only when every board of one provider fails, over 25% of
all boards fail, or the database can't be reached. One failed board shows on How it works. GitHub
switches schedules off after 60 days without a commit; the app then warns that its Job Listings may
be out of date, a day after the last fetch. Turn the workflow back on from the Actions tab.

To fetch into a throwaway database instead: `npm run db:scratch -- npm run job:fetch`.

### USAJobs

Federal Job Listings need a free USAJobs key. Until production has one, the fetch run logs
`usajobs_not_configured`, leaves USAJobs out, and does everything else. The owner sets it up once:

1. Request a key at <https://developer.usajobs.gov/apirequest/>. It comes by email, and belongs to the
   email address given: USAJobs wants that address with every request, as the `User-Agent`.
2. Add both as repository secrets (each command asks for the value):

   ```sh
   gh secret set USAJOBS_API_KEY
   gh secret set USAJOBS_EMAIL     # the address the key was requested with
   ```

   For local runs, put the same two in `.env`. Vercel doesn't need them.

3. Check it: with a Saved Search that has keywords or a place, run the fetch from the Actions tab. Its log has a
   `board_done` line for `usajobs`, with `"outcome":"fetched"`. `HTTP 401` or `403` there means the key or address is wrong.

Each run asks at most 20 different queries, made from the titles and places in Users' Saved Searches
(never Demo Accounts'), and keeps the newest 500 results of each: the API's most per request. The
fixtures were built from its documentation, so the first real run is the first check against real
answers; `"error":"Unexpected …"` in its record means they differ.

## Neon CLI

`neon.ts` declares which Neon services the project uses (Postgres only: sign-in is Better Auth in the
API, and Resume files go to Vercel Blob). Both Neon projects run 0.25–0.5 CU.

`.neon` (gitignored) links this folder to **`ardua-dev`** (`fancy-firefly-56671529`), so plain `neon` commands act on development.
Production commands name `ardua-prod` (`muddy-salad-68559168`) explicitly:

```sh
neon deploy                                            # apply neon.ts to ardua-dev, pull its URLs into .env
neon config plan --project-id muddy-salad-68559168     # preview changes to ardua-prod
neon env pull --project-id muddy-salad-68559168 --branch production --file .env.production.local
```

Keep production URLs out of `.env`: `npm run dev` and `npm run db:migrate` read `.env`, and should act on
the development database.

## Setting up another machine

The Neon and Vercel projects already exist. Sign-ins and links are per machine, so a second machine can
be connected at the same time as the first. Run each step from the repo root:

```sh
npm ci                                       # also points git at .githooks
cp .env.example .env                         # set BETTER_AUTH_SECRET: openssl rand -base64 32
npx neon login
npx neon link --project-id fancy-firefly-56671529   # writes .neon and pulls ardua-dev's URLs into .env
npx neon env pull --project-id muddy-salad-68559168 --branch production --file .env.production.local
npx vercel login
npx vercel link --project ardua              # writes .vercel/ and .env.local
```

- `neon link` replaces only the Neon variables in `.env` and keeps the other lines. To use local Postgres
  instead, set `DATABASE_URL` back to it and delete `DATABASE_URL_UNPOOLED`.
- Point `TEST_DATABASE_URL` in `.env` at your local Postgres server's `postgres` database. If the server
  has a password, put the user and password in the URL.
- `.env.local` holds only Vercel's `VERCEL_OIDC_TOKEN`; the app doesn't read it. `vercel link` also adds
  lines to `.gitignore`: discard them. `.gitignore` already covers `.vercel` and `.env.*`, and a bare
  `.env*` line would stop tracking `.env.example`.
- `ardua-dev` is shared. Don't run `npm run db:migrate` against it from a branch with unmerged migrations.

## Local development

```sh
cp .env.example .env     # then point DATABASE_URL at your dev database
npm install
npm run db:migrate
npm run dev              # API on :3100, web on :5173 (proxies /api)
```

To change the schema, edit `packages/core/src/db/schema.ts`, run `npm run db:generate -- --name <what_changed>`, review the
generated SQL, and commit it.

## Checks

`npm run proof` runs every check below except `smoke:scoring` and `demo:snapshot`, carries on past a failure, and exits
non-zero if any failed. Its raw output is `proof/<commit hash>.log` in the checkout that ran it
(`git worktree list` finds the others), which says if the working tree was dirty. Read that log
before running the checks again on the same commit. The pre-push hook runs the types and unit tests.

```sh
npm run lint && npm run format:check && npm run typecheck
npm run test:unit
npm run test:int     # needs Postgres; TEST_DATABASE_URL defaults to postgres://localhost:5432/postgres
npm run test:e2e     # builds, then runs Playwright against a throwaway database
npm run smoke:scoring  # one real Match, for under a cent; every test fakes Anthropic. Run it only when the owner asks
npm run screenshots  # saves the main views to screenshots/ (docs/agents/pr-screenshots.md)
```

### The demo's real Job Listings

Demo Accounts see the Job Listings in `packages/core/src/demo-seed/real-job-listings.json`: real ones
from the Watched Companies' boards, each with the sample User's Match. `npm run demo:snapshot` makes a
new one. It fetches every board into a throwaway database, scores the likeliest junior-developer Job
Listings with the real Anthropic API (about 2 cents), and keeps the 24 best Matches. Run it only when
the owner asks. Afterwards, check that the sample Applications in `demo-seed/seeds.ts`, which name
Job Listings by their place in the file, still read right. The next deploy takes the old ones out of
every Demo Account's feed. Tests use the fictional set in `demo-seed/sample-job-listings.ts`.
