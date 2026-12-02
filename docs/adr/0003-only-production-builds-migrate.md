# Only production builds migrate the database

`scripts/vercel-build.sh` runs `npm run db:migrate` only when `VERCEL_ENV` is `production`. Preview
builds skip migrations. After a migration merges, someone applies it to `ardua-dev` by hand.

## Why

- Every preview shares the `ardua-dev` database. If previews migrated, one unmerged branch could change
  the schema under every other preview and under local development.
- Running migrations inside the production build means a failed migration fails the build, so the
  previous deployment stays live.

## Consequences

- A preview of a branch that adds a migration runs against the old schema, until the migration
  is applied to `ardua-dev` by hand.
- Migrations are add-before-remove (`docs/deploy.md`), so the live code keeps working while a
  migration runs.
