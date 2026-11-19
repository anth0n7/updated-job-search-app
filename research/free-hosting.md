# Free-tier hosting for the app, Postgres, and the scheduled fetch

Research for issue #4. Sources are official pricing, docs and limits pages, read on 2026-11-18. Free tiers change often, so check the cited page again before you commit to one.

## Question

Which free tiers can host the parts of the app at $0/month, and which combination should we pick? The parts are:

- the React front end
- the Node/Express API
- Postgres with pgvector
- the scheduled job that reruns each Saved Search, fetches new Job Listings and scores each Match (AI scoring may take minutes)
- storage for uploaded Resumes

The app is also a public portfolio demo with a Demo Account, so cold starts that recruiters would see matter.

## Answer in brief

- **Recommended (A):**
  - **Vercel Hobby** for the React build and the Express API (one Vercel Function).
  - **Neon Free** for Postgres with pgvector.
  - **GitHub Actions cron** for the scheduled fetch and scoring, in a public repo.
  - **Vercel Blob** for Resumes.
  - Nothing sleeps for long. Neon is the only part that scales to zero, and it never pauses or deletes a project for inactivity. No card is needed for any of these.
- **Alternative (B):** Vercel Hobby for front end and API, plus **Supabase Free** for Postgres with pgvector, Storage for Resumes, and Cron. It's one vendor for data, files and auth, but a project with too little database activity in a week is paused.
- **Avoid for a live demo:**
  - **Render Free:** a web service spins down after 15 minutes and takes about 1 minute to come back. Free Postgres **expires after 30 days**.
  - **Fly.io:** there's no free tier.
  - **Railway Free:** $1/month of credit, and services sleep.
  - **Koyeb Free Postgres:** 5 compute-hours a month.
- **Watch out for Vercel Hobby cron jobs:** they run **at most once a day**, at an unpredictable time within the hour. Functions are capped at **300 s**. That's why the scheduled fetch should run on GitHub Actions (6 h per job), not Vercel cron.

## Front end and static hosting

| Host | Free-tier limits that matter | When exceeded | Card |
|---|---|---|---|
| **Vercel Hobby** | 100 GB Fast Data Transfer, 1M CDN requests, 1M function invocations, 4 h Active CPU, 360 GB-hrs memory, 100 deployments/day, 200 projects ([Hobby plan](https://vercel.com/docs/plans/hobby)) | "In most cases ... you will have to wait until 30 days have passed before you can use the feature again." There are no overage charges ([Hobby plan](https://vercel.com/docs/plans/hobby)) | No (a card is only asked for when upgrading) |
| **Netlify Free** | 300 credits/month, hard limit: a production deploy costs 15 credits, bandwidth 20 credits/GB, compute 10 credits/GB-hr, 2 credits per 10k requests ([pricing](https://www.netlify.com/pricing/), [credit plans](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/credit-based-pricing-plans/)) | **Sites pause** and visitors see "Site not available" until the next cycle. You can't buy more credits on Free ([billing FAQ](https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/billing-faq-for-credit-based-plans/)) | Not stated |
| **Cloudflare Pages** | 500 builds/month, 1 concurrent build, 20-minute build timeout, 20,000 files per site, 25 MiB per asset, 100 projects. No bandwidth limit is stated ([limits](https://developers.cloudflare.com/pages/platform/limits/)) | Not stated | Not stated |

Notes:

- On Netlify, 20 deploys a month use up the whole 300 credits (20 × 15 = 300) before any traffic is counted. That's tight for a project under active development.
- Cloudflare's docs now point new static sites to Workers Static Assets. Either works for a React SPA.

## Node/Express API hosting

| Host | Free-tier limits | Sleep and cold start | When exceeded | Card |
|---|---|---|---|---|
| **Vercel Functions (Hobby)** | Express deploys with zero config as **one Vercel Function** on Fluid compute ([Express on Vercel](https://vercel.com/docs/frameworks/backend/express)). Max duration is **300 s** ([fluid compute](https://vercel.com/docs/fluid-compute)). 4 h Active CPU/month: time spent waiting on I/O, such as LLM calls, is not active CPU. 1M invocations | Fluid compute reduces cold starts with bytecode caching and **pre-warming on production deployments** ([fluid compute](https://vercel.com/docs/fluid-compute)). No server sleeps | Feature blocked for 30 days | No |
| **Render Free** | 750 instance-hours/month per workspace. No persistent disk, single instance, local files lost on spin-down ([Render free](https://render.com/docs/free)) | **Spins down after 15 minutes idle. Spin-up takes about 1 minute** (the browser shows a loading page) | All free services are suspended until next month. Bandwidth overage without a card also suspends them | Not needed to deploy |
| **Railway Free** | $1/month of usage credit. 1 project, 3 services (0.5 GB RAM each). Separately, a one-time $5, 30-day trial ([Railway free trial](https://docs.railway.com/reference/pricing/free-trial)) | Services **sleep after 5–10 minutes** without outbound traffic and wake on request | Services stop until the next cycle | No |
| **Koyeb Free** | One free instance per organization: 512 MB RAM, 0.1 vCPU, Frankfurt or Washington only, no volumes, "not production" ([instances](https://www.koyeb.com/docs/reference/instances)) | **Scales to zero after 1 hour** without traffic. Cold-start time isn't stated | Not stated | Not stated |
| **Fly.io** | **No free tier**: a $1, 7-day trial only. Bills under $5 are waived, but a card is required after the trial ([Fly pricing](https://docs.fly.io/about/pricing)) | — | — | Yes, after the trial |
| **Cloudflare Workers Free** | 100k requests/day, **10 ms CPU per request and per Cron Trigger**, 128 MB, 50 subrequests per invocation ([Workers limits](https://developers.cloudflare.com/workers/platform/limits/)) | Effectively no cold start (isolates) | Error 1027 (requests) or 1102 (CPU/memory) | Not stated |
| **Netlify Functions** | Draw from the 300 credits. Scheduled functions are capped at **30 s** ([scheduled functions](https://docs.netlify.com/build/functions/scheduled-functions/)) | — | Sites pause | Not stated |

Notes:

- Workers are not a natural fit for an Express app. The 10 ms CPU cap is also risky for parsing big job-board payloads and assembling embedding batches.
- Vercel's Hobby plan is for personal, non-commercial use under its Terms. A personal portfolio fits that.

## Postgres with pgvector

| Provider | Free-tier limits | Inactivity behaviour | pgvector | When exceeded | Card |
|---|---|---|---|---|---|
| **Neon Free** | 100 projects, **1 GB storage per project** (20 GB total), 100 CU-hours per project per month, autoscaling up to 2 CU, 5 GB egress, 10 branches, 6 h history ([Neon pricing](https://neon.com/pricing)) | Compute suspends after 5 minutes idle and **restarts on the next query**. **Never paused or deleted for inactivity** | Yes, on every plan ([pgvector](https://neon.com/docs/extensions/pgvector)) | CU-hours or egress: compute suspended until next period. Storage: **writes blocked**. No data is deleted | No |
| **Supabase Free** | 2 active projects, **500 MB DB** per project, shared CPU and 500 MB RAM, 1 GB file storage (50 MB max per file), 5 GB egress, 50k MAU, 500k Edge Function invocations ([pricing](https://supabase.com/pricing)) | **Paused after a week without "sufficient user database activity"**. You get an email a week before. Restorable for 1 year ([project pausing](https://supabase.com/docs/guides/platform/free-project-pausing)) | Yes (extension) | Not documented for Free. Free is never charged ([cost control](https://supabase.com/docs/guides/platform/cost-control)) | No |
| **Render Postgres Free** | 1 GB, one per workspace, no backups ([Render free](https://render.com/docs/free)) | **Expires 30 days after creation**, then a 14-day grace period before deletion | Yes on Render Postgres ([extensions](https://render.com/docs/postgresql-extensions)). Free isn't stated | Disqualified by the expiry | — |
| **Aiven Free PG** | 1 CPU, 1 GB RAM, **1 GB disk**, max 20 connections, backups included, no time limit ([free plan](https://aiven.io/docs/platform/concepts/free-plan), [PG free tier](https://aiven.io/docs/products/postgresql/concepts/pg-free-tier)) | **May be powered off** if idle (you're notified and can power it back on). Aiven may change region or config at any time | Not stated on the free-tier page | — | No |
| **Koyeb Postgres Free** | 0.25 vCPU, 1 GB RAM, 1 GB storage, **5 compute-hours/month**. Sleeps after 5 minutes ([databases](https://www.koyeb.com/docs/databases)) | Sleeps | Yes (0.8.0) | Not stated | — |
| **Xata** | Self-hosted open source, or a Cloud **free trial**. No ongoing free cloud tier is listed ([pricing](https://www.xata.io/pricing)) | — | — | — | No for the trial |

Notes:

- Neon's free storage is stated as 1 GB per project in the current pricing, which is enough for thousands of Job Listings with embeddings.
- A 1536-dimension float vector is about 6 KB, so 1 GB holds roughly 100k+ embedded rows before other data.

## Scheduled jobs (the Saved Search fetch and Match scoring)

| Scheduler | Frequency | Run-time limit | Gotchas | Card |
|---|---|---|---|---|
| **GitHub Actions cron** | Every 5 minutes at most. Runs may be delayed under load ([events](https://docs.github.com/en/actions/reference/workflows-and-actions/events-that-trigger-workflows)) | **6 h per job** ([limits](https://docs.github.com/en/actions/reference/limits)) | **Free for public repos** on standard runners. Private repos get $12/month of compute, about 2,000 Linux minutes ([billing](https://docs.github.com/en/billing/concepts/product-billing/github-actions)). **In public repos, scheduled workflows are disabled after 60 days with no repo activity** | No |
| **Vercel cron (Hobby)** | **Once per day at most**. Fires anywhere in the hour (±59 min). More frequent expressions fail at deploy time ([cron usage](https://vercel.com/docs/cron-jobs/usage-and-pricing)) | Function limit, 300 s | Vercel calls Cron Jobs "legacy", to be migrated to "Schedules" | No |
| **Cloudflare Cron Triggers** | Down to every minute ([cron triggers](https://developers.cloudflare.com/workers/configuration/cron-triggers/)) | 15 min wall clock, but **10 ms CPU** on Free; 5 triggers per account ([limits](https://developers.cloudflare.com/workers/platform/limits/)) | The CPU cap rules out heavy parsing or scoring | Not stated |
| **Supabase Cron (pg_cron)** | Every second up to yearly. Can make HTTP calls, such as invoking an Edge Function ([Supabase Cron](https://supabase.com/docs/guides/cron)) | Jobs should run ≤ 10 min, and ≤ 8 concurrent jobs are recommended. Edge Functions on Free get **150 s wall clock, 2 s CPU** ([function limits](https://supabase.com/docs/guides/functions/limits)) | The work itself must run somewhere that allows long jobs | No |
| **Render cron jobs** | **Not available on Free** ([Render free](https://render.com/docs/free)) | — | — | — |
| **Netlify scheduled functions** | Hourly or more often | **30 s** | Uses credits | Not stated |

## File storage for uploaded Resumes

| Store | Free allowance | When exceeded | Card |
|---|---|---|---|
| **Vercel Blob (Hobby)** | 1 GB storage, 10k simple operations, 2k advanced operations (uploads, lists), 10 GB transfer. Rate limits of 20 simple and 15 advanced operations per second. Max file size 5 TB ([Blob pricing](https://vercel.com/docs/vercel-blob/usage-and-pricing)) | Blob is unusable for 30 days. Nothing is charged | No |
| **Supabase Storage** | 1 GB, 50 MB per file ([pricing](https://supabase.com/pricing)) | Not documented for Free | No |
| **Cloudflare R2** | 10 GB-month, 1M Class A and 10M Class B operations, **free egress** ([R2 pricing](https://developers.cloudflare.com/r2/pricing/)) | Billed | You need an "R2 subscription" via checkout ([get started](https://developers.cloudflare.com/r2/get-started/)). The docs don't say whether a card is needed; in practice, expect to add a payment method (unverified) |
| **Neon Object Storage** | 5 GB per project ([Neon pricing](https://neon.com/pricing)) | Suspended with egress | No |

## Recommended $0/month combinations

### A. Vercel, Neon, GitHub Actions and Vercel Blob (recommended)

- **Front end and API:** one Vercel Hobby project. The React build is served from the CDN. Express runs as a single Fluid-compute function, pre-warmed in production, so recruiters don't hit a server that has to wake up. Interactive requests must finish within 300 s.
- **Database:** Neon Free with pgvector.
  - The first query after 5 idle minutes wakes the compute. That's a short delay, not Render's minute.
  - No inactivity pausing or deletion, so the Demo Account survives quiet months.
  - Using the pooled connection string is advisable for serverless (not verified here).
- **Scheduled fetch and Match scoring:** a GitHub Actions workflow on `schedule` (for example hourly or a few times a day).
  - It runs a TypeScript script that reads Saved Searches, fetches Job Listings, scores Matches and writes them straight to Neon.
  - 6 h per job, free in a public repo.
  - The same workflow can reset the Demo Account.
- **Resumes:** Vercel Blob (1 GB). Use client uploads to avoid transfer charges.
- **Trade-offs:**
  - **GitHub turns off the schedule after 60 days with no repo activity.** Fix: keep committing, or have the workflow make a small keep-alive commit. Either way, check the Actions tab.
  - A public repo exposes the workflow, so every key goes in Actions secrets.
  - Vercel Hobby is non-commercial.
  - Going over a Vercel limit blocks the feature for 30 days rather than billing you.

### B. Vercel and Supabase

- **Front end and API:** Vercel Hobby, as in A.
- **Database, Resumes and auth:** Supabase Free.
  - Postgres with pgvector, 500 MB.
  - Storage, 1 GB, for Resumes.
  - Supabase Auth, 50k MAU, if wanted.
- **Scheduling:** Supabase Cron can trigger the fetch. The long-running part still has to run on GitHub Actions or be split into chunks of 300 s or less behind a Vercel endpoint. Supabase Edge Functions get only 150 s and 2 s of CPU.
- **Trade-offs:**
  - One dashboard for data, files and auth.
  - DB is half Neon's size.
  - **Pausing after a week of too little user activity** would take the public demo offline until it's manually restored. An hourly scheduled fetch that writes rows should count as activity, but Supabase doesn't define "sufficient", so this is a risk.

### Rejected for this project

- **Render Free:** ~1 minute cold start for recruiters, the database expires after 30 days, and no cron jobs on Free.
- **Fly.io:** no free tier.
- **Railway Free:** $1 of credit, and services sleep.
- **Koyeb:** free DB has 5 compute-hours/month, and the API instance sleeps after 1 h.
- **Netlify:** 300 credits are used up by ~20 deploys, after which the site pauses.
- **Cloudflare Workers as the API or scheduler:** 10 ms CPU, and not native Express.
- **Xata:** trial only.

## Open points / not verified

- The exact wording of Vercel's Hobby "non-commercial" rule. It's in the Terms, which weren't re-read here; a personal portfolio is the textbook allowed case.
- Whether Cloudflare R2 checkout requires a card.
- Neon's cold-start latency figure. The docs only say compute "restarts on the next query".
- Whether pg_cron activity alone keeps a Supabase project from pausing.
- LLM/embedding API costs for Match scoring are outside hosting and not covered here.
