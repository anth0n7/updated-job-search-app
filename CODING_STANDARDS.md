# Coding standards

Judgement rules for reviewing a diff. Lint, Prettier, types, the pre-commit hook and CI enforce the
mechanical ones (formatting, package import boundaries, secrets, avoided words in on-screen text);
this file holds what they can't. Each rule names where it was decided. Cite a rule by its bold name
("Fake only"), not by position.

## Data and accounts

- **Shared rows stay read-only on per-account paths.** Fetched and sample Job Listings belong to
  every account, so code running for one account's request never writes them. Per-account
  differences (such as a Demo Account's relative dates) are computed when read. _(#16 review)_
- **Personal queries are scoped to the signed-in account.** Queries read Job Listings from
  `viewerJobListings(db, viewer)` in `packages/core/src/viewer-job-listings.ts`, never from the
  `jobListings` table: it applies which Job Listings the account may see and the Demo Account's
  shifted dates. Lint allows the table only where Job Listings are written, and in tests. Account
  separation lives in the API layer, not Postgres row-level security. _(#14, architecture review)_
- **The server enforces every limit** (uploads, AI caps, demo limits, text lengths, row counts).
  The UI only reflects them. _(#14)_
- **Migrations add before they remove.** Add a column or table, use it, and drop the old one in a
  later deploy. _(`docs/deploy.md`)_

## Tests

- **Test through the highest seam:** an HTTP request in, the response and database state out (or
  a scheduled job entry point in, database state out). Assert on behaviour, never on internal
  calls, query shapes, or component internals. _(#14 Testing Decisions)_
- **Table-driven unit tests only for the decision rules #14 names:** label rules, quote
  verification, the location parser, redaction, experience-year counting. Everything else is
  tested through the API.
- **Fake only** the Anthropic client, the Job Source HTTP fetcher, blob storage, the clock, and
  Google's OAuth token endpoint (`signInWithGoogle` in `packages/api/src/testing.ts`), plus our own
  API in component tests (see "UI behaviour gets a component test"). Postgres is real and
  throwaway. _(#14; Google added in #20)_
- **UI behaviour gets a component test** (`packages/web/src/**/*.test.tsx`, jsdom): render the
  page, stub our own API at `fetch` with responses typed by the `@ardua/shared` schemas, and drive
  it with Testing Library. Only browser behaviour (keys, panels, what renders) is tested there;
  server behaviour stays in the API tests. _(#18)_

## Words

- **Glossary terms** in code names and comments: each `GLOSSARY.md` entry lists the words to avoid
  ("Job Listing", not "posting"; "Demo Account", not "guest account"). Lint already checks text
  people see (`eslint-rules/glossary-words.js`); copying the prototype's wording doesn't excuse an
  avoided word.

## UI

- **New screens match the prototype** on the `prototype/phase1-screens` branch
  (`prototype/ardua/src`): its components, Signal labels and colours, with amber kept for buttons.
  _(#13, #14)_
