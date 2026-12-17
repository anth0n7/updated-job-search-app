# Ardua

Ardua finds jobs on company career pages, checks them against your resume requirement by requirement,
and tracks your applications from saved to offer.

**[Try the live demo](https://ardua.vercel.app)**. No sign-up needed: you get a private copy with a
fictional junior developer, real job listings, and sample applications. It's deleted after 24 hours.

![The Jobs feed, with each job listing labeled by how well it matches](docs/images/jobs.png)

## What it does

- **Collects jobs on a schedule.** Four times a day it reads the Greenhouse, Lever, and Ashby boards of
  about 100 companies, plus Remotive, RemoteOK, and USAJobs.
- **Explains every match.** Each scored job gets a label (Strong, Good, Stretch, or Unlikely) and the checklist
  behind it, quoting both the job listing and your resume.
- **Reads your resume.** Upload a PDF or Word file, or paste the text, and it fills in a profile for you
  to review.
- **Tracks applications.** Each has a stage, notes, and a timeline. You can also add jobs you found
  elsewhere.
- **Searches and saves searches**, hides jobs and companies, and lets you add companies to watch.

| A match, with its evidence                                                                | Application tracking                                           |
| ----------------------------------------------------------------------------------------- | -------------------------------------------------------------- |
| ![A checklist quoting the job listing and the resume side by side](docs/images/match.png) | ![Applications grouped by stage](docs/images/applications.png) |

## How it works

```mermaid
flowchart LR
  Sources["Company boards and job sites"] -->|"4 times a day"| Fetch["Fetch job<br/>(GitHub Actions)"]
  Fetch --> DB[("Postgres<br/>(Neon)")]
  Fetch -->|"unscored jobs, in batches"| Claude["Claude API"]
  Claude -->|"finished batches"| Hourly["Hourly job<br/>(GitHub Actions)"]
  Hourly -->|"check quotes, pick label"| DB
  DB <--> API["Express API<br/>(Vercel Function)"]
  API <--> Web["React app"]
  API <-->|"score one job now"| Claude
```

## Problems worth explaining

### Trusting an AI's answer

A model can invent evidence that sounds right. So the AI only fills in a checklist, and must quote the
job listing and the resume for what it claims. Code then looks for each quote in the original text,
ignoring formatting but not wording. Quotes it can't find get one retry, and if they still can't be
found, that requirement becomes "unknown" and never counts for or against you. The label comes from
fixed rules in code, so the same checklist always gets the same label.

Code: [`verify-quote.ts`](packages/core/src/verify-quote.ts),
[`label-rules.ts`](packages/core/src/label-rules.ts)

### Keeping AI spend under a hard limit

A public demo that calls a paid API needs limits that hold when requests arrive together. Before each
call, the app reserves the most that call could cost, inside a transaction that holds a Postgres
advisory lock. Parallel requests take turns at that check, so they can't all slip under the limit at
once. The real cost replaces the reservation afterwards. If a call times out, the full reservation
counts as spent, because it may still be billed. There are separate limits for each user, for all demos
together, and for the whole app.

Code: [`ai-gateway.ts`](packages/core/src/ai-gateway.ts)

### Knowing when a job is really gone

Job boards fail, and a broken board can look like an empty one. A job listing closes only after it's
missing from two successful fetches in a row, and a large board that suddenly lists nothing gets three
days before its jobs close. The same job found in several places is kept as one, and stays open while any
of them still lists it.

Code: [`save-board.ts`](packages/core/src/fetching/save-board.ts),
[`duplicates.ts`](packages/core/src/fetching/duplicates.ts)

## Tech stack

| Part    | Built with                                                          |
| ------- | ------------------------------------------------------------------- |
| Web     | React, TypeScript, Vite, React Router, TanStack Query, Tailwind CSS |
| API     | Node.js, Express 5, Zod, Better Auth (Google sign-in)               |
| Data    | PostgreSQL on Neon, Drizzle ORM                                     |
| AI      | Claude API with structured output, prompt caching, and batches      |
| Testing | Vitest, Testing Library, Supertest, Playwright                      |
| Hosting | Vercel, with scheduled jobs on GitHub Actions                       |

API and job tests run against a real, throwaway Postgres database, and only outside services are faked.
CI runs lint, types, unit, integration, and end-to-end tests, and scans for secrets on every pull request.

## How I used AI

I built Ardua with Claude Code, which wrote much of the code. I decided what to build and how it should
behave, working through [GitHub issues](https://github.com/anth0n7/updated-job-search-app/issues?q=is%3Aissue)
and pull requests. The rules the code is held to are in [`CODING_STANDARDS.md`](CODING_STANDARDS.md), the
project's vocabulary is in [`GLOSSARY.md`](GLOSSARY.md), and larger decisions are in [`docs/adr`](docs/adr).

## Code layout

npm workspaces under `packages/`:

| Package  | What it holds                                              | Runs in         |
| -------- | ---------------------------------------------------------- | --------------- |
| `web`    | The React app                                              | Browser         |
| `api`    | The REST API under `/api`                                  | Vercel Function |
| `jobs`   | Scheduled scripts (fetch run, hourly job)                  | GitHub Actions  |
| `shared` | Browser-safe Zod schemas and types used by `web` and `api` | Both            |
| `core`   | Database access, domain rules, AI calls, logging           | Server only     |

`web` may import only `shared`. ESLint enforces this, so database code can't reach the browser.

## Running it locally

You need Node.js 22 and an empty PostgreSQL database.

```sh
npm install
cp .env.example .env     # then set DATABASE_URL (with a user and password if yours needs them)
                         # and BETTER_AUTH_SECRET
npm run db:migrate
npm run dev              # web on http://localhost:5173, API on :3100
```

The demo works without any API keys, but live scoring needs an Anthropic key. See
[docs/deploy.md](docs/deploy.md) for the rest of the setup, testing, and deploying.
