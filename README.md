# Ardua

A personal job search app that finds job listings, ranks them by how well a user matches, and tracks the
user's applications.

## Layout

npm workspaces under `packages/`:

| Package  | What it holds                                                  | Runs in         |
| -------- | -------------------------------------------------------------- | --------------- |
| `web`    | React + Vite + React Router + TanStack Query + Tailwind/shadcn | Browser         |
| `api`    | Express 5 REST API under `/api`                                | Vercel Function |
| `jobs`   | Scheduled scripts (fetch run, hourly job)                      | GitHub Actions  |
| `shared` | Browser-safe Zod schemas and types used by `web` and `api`     | Both            |
| `core`   | Database access (Drizzle + Postgres), domain rules, logging    | Server only     |

`web` may import only `shared`. ESLint enforces this, so database code can't reach the browser.

See [docs/deploy.md](docs/deploy.md) for running, testing, and deploying.
