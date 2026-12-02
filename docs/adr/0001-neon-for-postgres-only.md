# Neon for Postgres only; sign-in and Resume files live elsewhere

Ardua uses Neon only as its Postgres host. Sign-in is Better Auth running inside the Express API, with
its tables in our own schema. Resume files go to Vercel Blob. `neon.ts` sets `auth: false`, and the
Neon project has no object storage.

Neon's skills and docs suggest Neon Auth for sign-in and Neon Object Storage for uploads. Those
suggestions do not apply here.

## Why

- Better Auth inside the API keeps users, sessions and the rest of the data in one database and one
  codebase. That also makes the test helper `createUserWithSession` possible.
- Vercel Blob sits on the same platform as the app and its free tier, so Resume uploads need no
  second storage provider.
- Both choices keep Neon replaceable by any Postgres host.

## Consequences

- Work on sign-in (#20) builds on Better Auth, and work on Resume upload (#29) builds on Vercel Blob.
- Moving to Neon's own services means reopening this decision first.
