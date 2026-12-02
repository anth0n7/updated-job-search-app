# Deploying Ardua

One Vercel Hobby project serves everything at one address: the React build from the CDN, and the
Express API as one function under `/api`. Postgres is on Neon Free.

## How a deploy works

`vercel.json` runs `npm run vercel-build` (`scripts/vercel-build.sh`):

1. **Migrations.** On production builds only, `npm run db:migrate` applies the committed SQL in
   `packages/core/drizzle/` to `DATABASE_URL`. If a migration fails, the script exits non-zero, the
   build fails, and the previous deployment stays live.
2. **API bundle.** `scripts/bundle-api.mjs` bundles the Express app and the workspace packages into
   `packages/api/dist/vercel.js`. The committed `api/index.js` re-exports it as the Vercel Function.
3. **Web build.** Vite builds `packages/web` into `packages/web/dist`.

Rewrites send `/api/*` to the function and every other path to `index.html`.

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
After merging a migration, apply it to `ardua-dev` by hand: `DATABASE_URL=<ardua-dev URL> npm run db:migrate`.
Never point a preview at production.

## One-time setup (owner)

1. **Neon.** Create two projects, `ardua-prod` and `ardua-dev`, with no payment card. Set each one's
   compute cap to 0.5 CU. Copy each project's **pooled** connection string.
2. **Vercel.** Import the GitHub repo as one Hobby project, with no payment card. Leave the framework
   preset as "Other"; `vercel.json` sets the commands. Set Node.js to 22.x.
3. **Environment variables** (Project → Settings → Environment Variables):
   - **Production:** `DATABASE_URL` (the `ardua-prod` pooled URL, host ends in `-pooler`) and
     `DATABASE_URL_UNPOOLED` (the direct URL, used only by migrations).
   - **Preview** and **Development:** the same two variables, from `ardua-dev`.

   The API uses the pooled URL through `pg`, with `attachDatabasePool` from `@vercel/functions`, so
   idle connections close before Vercel suspends an instance. Migrations use the direct URL, because
   Neon's pooler doesn't keep the session state that migration tools rely on.

4. Push to `main`. The production build migrates `ardua-prod` and deploys.

## Neon CLI

`neon.ts` declares which Neon services the project uses (Postgres only: sign-in is Better Auth in the
API, and Resume files go to Vercel Blob). Both Neon projects run 0.25–0.5 CU.

`.neon` (gitignored) links this folder to **`ardua-dev`**, so plain `neon` commands act on development.
Production commands name it explicitly:

```sh
neon deploy                                            # apply neon.ts to ardua-dev, pull its URLs into .env
neon config plan --project-id muddy-salad-68559168     # preview changes to ardua-prod
neon env pull --project-id muddy-salad-68559168 --branch production --file .env.production.local
```

Keep production URLs out of `.env`: `npm run dev` and `npm run db:migrate` read `.env`, and should act on
the development database.

## Local development

```sh
cp .env.example .env     # then point DATABASE_URL at your dev database
npm install
npm run db:migrate
npm run dev              # API on :3100, web on :5173 (proxies /api)
```

To change the schema, edit `packages/core/src/db/schema.ts`, run `npm run db:generate`, review the
generated SQL, and commit it.

## Checks

```sh
npm run lint && npm run format:check && npm run typecheck
npm run test:unit
npm run test:int     # needs Postgres; TEST_DATABASE_URL defaults to postgres://localhost:5432/postgres
npm run test:e2e     # builds, then runs Playwright against a throwaway database
```
