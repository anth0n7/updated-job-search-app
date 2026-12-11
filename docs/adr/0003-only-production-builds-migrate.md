# Only production builds migrate the database

`scripts/vercel-build.sh` runs `npm run db:migrate` only when `VERCEL_ENV` is `production`. Preview
builds skip migrations. After a migration merges, CI's `migrate-dev` job applies it to `ardua-dev`: it
runs only on pushes to `main`, once every other CI job passes.

## Why

- Every preview shares the `ardua-dev` database. If previews migrated, one unmerged branch could change
  the schema under every other preview and under local development.
- Running migrations inside the production build means a failed migration fails the build, so the
  previous deployment stays live.
- Applied by hand, merged migrations piled up unapplied on `ardua-dev`. A push to `main` holds only
  merged code, so CI can apply them without letting an unmerged branch in.

## Consequences

- A preview of a branch that adds a migration runs against the old schema, until the branch merges and
  CI passes.
- `migrate-dev` connects with its own repository secret, `ARDUA_DEV_DATABASE_URL`. The `DATABASE_URL`
  secret is production's, for the hourly job.
- Migrations are add-before-remove (`docs/deploy.md`), so the live code keeps working while a
  migration runs.
