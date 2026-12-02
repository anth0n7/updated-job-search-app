# Coding standards

Judgement rules for reviewing a diff. Lint, Prettier, types, the pre-commit hook and CI enforce the
mechanical ones (formatting, package import boundaries, secrets); this file holds what they can't.
Each rule names where it was decided.

## Data and accounts

1. **Shared rows stay read-only on per-account paths.** Fetched and sample Job Listings belong to
   every account, so code running for one account's request never writes them. Per-account
   differences (such as a Demo Account's relative dates) are computed when read. _(#16 review)_
2. **Personal queries are scoped to the signed-in account.** Which Job Listings an account may see
   comes from `visibleTo` in `packages/core/src/visibility.ts`, never a hand-written filter. Account
   separation lives in the API layer, not Postgres row-level security. _(#14)_
3. **The server enforces every limit** (uploads, AI caps, demo limits, text lengths, row counts).
   The UI only reflects them. _(#14)_
4. **Migrations add before they remove.** Add a column or table, use it, and drop the old one in a
   later deploy. _(`docs/deploy.md`)_

## Tests

5. **Test through the highest seam:** an HTTP request in, the response and database state out (or
   a scheduled job entry point in, database state out). Assert on behaviour, never on internal
   calls, query shapes, or component internals. _(#14 Testing Decisions)_
6. **Table-driven unit tests only for the decision rules #14 names:** label rules, quote
   verification, the location parser, redaction, experience-year counting. Everything else is
   tested through the API.
7. **Fake only** the Anthropic client, the Job Source HTTP fetcher, blob storage, and the clock.
   Postgres is real and throwaway. _(#14)_

## Words

8. **Glossary terms** in code, comments, and UI text: each `GLOSSARY.md` entry lists the words to
   avoid ("Job Listing", not "posting"; "Demo Account", not "guest account").

## UI

9. **New screens match the prototype** on the `prototype/phase1-screens` branch
   (`prototype/ardua/src`): its components, Signal labels and colours, with amber kept for buttons.
   _(#13, #14)_
