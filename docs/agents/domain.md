# Domain docs

`GLOSSARY.md` holds the domain's words. Use its terms in issue titles, code names and tests; if a
concept is missing, say so.

Decisions are in `docs/adr/`. If your work contradicts one, say so rather than overriding it. Read:

- **0001, Neon for Postgres only**: before work on sign-in, Resume files, or Neon's other services.
- **0002, pooled and direct database URLs**: before changing how code connects, or using session state
  (`SET`, session locks, temporary tables).
- **0003, only production builds migrate**: before changing migrations, previews, or deploys.
