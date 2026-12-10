# The API uses Neon's pooled URL through `pg`; migrations use the direct URL

On Vercel, the API connects with `pg` to Neon's pooled URL (`DATABASE_URL`, host ending in
`-pooler`). It passes the pool to `attachDatabasePool` from `@vercel/functions`
(`packages/api/src/vercel.ts`). Migrations connect to the direct URL (`DATABASE_URL_UNPOOLED`).

## Why

- Vercel can suspend an instance at any time. `attachDatabasePool` closes idle connections before
  that happens, so suspended instances don't hold Neon connections open.
- Neon's pooler runs in transaction mode and doesn't keep session state. Migration tools rely on
  session state, so migrations need the direct URL.
- Plain `pg` (rather than Neon's serverless driver) keeps the same driver in local development,
  tests and production.

## Consequences

- Each environment needs both variables. Without `DATABASE_URL_UNPOOLED`, migrations fall back to
  `DATABASE_URL`.
- Code that needs session state (session advisory locks, `SET`, temporary tables) must not run on
  the pooled connection. Transaction-scoped ones (`pg_advisory_xact_lock`) may: they end with their
  transaction.
