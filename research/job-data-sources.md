# Which job data sources can feed the app for free?

Research for issue #2. Checked 2026-11-18 against official docs, terms pages and live API responses. Terms in **bold** come from `GLOSSARY.md`.

## Answer

**Primary: the public ATS job board APIs (Greenhouse, Lever, Ashby), polled for a curated list of companies.** They are free and need no key. They return the full description, structured location/remote flags, a posted or updated date, and an apply URL. Salary comes back when the employer publishes it.

**Fallbacks:**
- **Adzuna** for broad US keyword search. It has a free key and its terms allow "personal job search" use, but it returns only a snippet of the description.
- **Remotive** and **RemoteOK** for remote roles. Both are free, with attribution and link-back required.
- **USAJobs** for federal roles. It is free, its Public Data may be reused, and the key is personal.

**Avoid:** scraping LinkedIn or Indeed. LinkedIn's terms ban it outright, and Indeed and Jooble restrict it too. JSearch is metered and too small for a scheduled fetch.

## Comparison

| Source | Cost / access | US + remote coverage | Full description? | Salary | Posted date | Apply URL | Limits | ToS notes |
|---|---|---|---|---|---|---|---|---|
| Greenhouse Job Board API | Free, no auth for GET | Per company; strong for US tech | Yes (`content=true`) | `pay_input_ranges` on single-job call (`pay_transparency`) | `updated_at`; `first_published` (single-job, also seen in list w/ content) | `absolute_url` | Unspecified ("may be rate limited") | Public board data; no ToS on page |
| Lever Postings API | Free, no auth for GET | Per company; `workplaceType` remote/hybrid/on-site | Yes (HTML + plain) | `salaryRange` (optional) | `createdAt` (present in live response, not in docs) | `hostedUrl`, `applyUrl` | GET unspecified | Docs: published postings "may be scraped by third parties" |
| Ashby Posting API | Free, no auth shown | Per company; `isRemote`, `workplaceType` | Yes (`descriptionHtml`/`Plain`) | `compensation` with `includeCompensation=true` | `publishedAt` | `jobUrl`, `applyUrl` | Unspecified | None stated |
| Workable widget | Free, no auth (unofficial) | Per company | Varies | Rarely | Yes | Yes | Unknown | **Not officially documented**; live call hit a Cloudflare redirect. Treat as fragile |
| Adzuna | Free key, no card | US supported (country path `us`) | **No, snippet only** | `salary_min/max` (may be predicted: `salary_is_predicted`) | `created` | `redirect_url` (via Adzuna) | Not published ("may vary") | Personal job search allowed; "Adzuna" label/link required on listings; delete data on termination; commercial use needs a licence |
| USAJobs | Free key by application | US federal only; few junior SWE roles | Yes | Yes (GS ranges) | Yes | Yes | 500 rows/page, 10,000 rows/query | Public Data may be stored and redistributed; credentials personal; User-Agent = your email; must not imply OPM endorsement |
| Remotive | Free, no key | Remote only, global (filter `candidate_required_location`) | Yes (HTML) | `salary` (optional text) | `publication_date` | `url` (Remotive page) | ~4 calls/day advised; >2/min blocked | **24 h delay**; must link back + credit Remotive; no re-submitting to other job boards; no email-capture use |
| RemoteOK | Free, no key | Remote only, global | Yes (HTML) | `salary_min/max` often 0 | `date` | `apply_url`, `url` | Unspecified | Must link back (followed link) + credit "Remote OK"; logo not allowed |
| Arbeitnow | Free, no key | Mostly Europe (London/Paris/Amsterdam/Germany in live sample); `remote` bool | Yes (HTML) | None | `created_at` | `url` | "please do not abuse" | Link-back appreciated; updated hourly. **Poor fit for US** |
| The Muse | Free; key optional | US-heavy; `level=Entry Level`, `Flexible / Remote` location | Yes (`contents`) | No | `publication_date` | `refs.landing_page` | 500/h unauth, 3,600/h with key (secondary sources; official page returned 403 to us) | Couldn't verify ToS: site blocks automated fetch |
| Jooble | Key on request | Global aggregator | Snippet | Some | Yes | Via Jooble | Unknown | Site ToS bars bots/crawlers and republication without permission; API is a partner program (pay-per-click model) |
| JSearch (OpenWeb Ninja / RapidAPI) | Free tier ~50 requests (official manifest: $0.15 credit); then $0.03 per 10 requests | Broad; aggregates Google for Jobs (LinkedIn, Indeed, Glassdoor…) | Yes | Yes | Yes | Yes | Credit-metered | Paid scraping proxy. Third-party pages give conflicting free quotas (100 to 200/mo) |
| LinkedIn / Indeed scraping | n/a | n/a | n/a | n/a | n/a | n/a | n/a | **Ruled out.** LinkedIn User Agreement §8.2 bans bots, scripts, and copying or displaying content obtained from the Services. Indeed claims rights in its compilations and bans scraping in the sections we could read |

## Key findings

1. **The ATS APIs are the best free data, but they are per company, not search.** Each call takes one company's board token (`boards-api.greenhouse.io/v1/boards/{token}/jobs?content=true`, `api.lever.co/v0/postings/{site}`, `api.ashbyhq.com/posting-api/job-board/{name}`). You cannot keyword-search across companies. The app has to keep a list of companies to watch and filter the fetched **Job Listings** itself.
2. **Only full descriptions support a real Match.** Adzuna and Jooble return snippets, so scoring a **Match** against a **Primary Resume** is weaker for those listings unless the app opens `redirect_url`, which would mean scraping a third-party page. The ATS sources, Remotive, RemoteOK, USAJobs and The Muse all return full HTML descriptions.
3. **Attribution is a UI requirement.** Adzuna, Remotive and RemoteOK all require a visible credit plus a link back to their listing page. Adzuna's label must be at least 116x23 px. Remotive also bans using listings to collect signups or emails. Keep that in mind for a public **Demo Account** that shows Remotive data.
4. **Freshness differs by source.** ATS data is live. Arbeitnow updates hourly. Remotive is delayed 24 h and advises at most about 4 fetches a day. A **Saved Search** rerun every few hours is fine everywhere. Polling Remotive faster than every 30 s gets you blocked.
5. **Dedup across sources is needed.** One company's job can show up through its own ATS, Adzuna and Remotive with different IDs and URLs. ATS IDs are stable within a source. Across sources, match on company plus normalized title plus location.
6. **Salary is patchy.** Greenhouse needs a separate single-job call with `pay_transparency`. Ashby needs `includeCompensation=true`. Lever's `salaryRange` is optional. Adzuna's salaries may be *predicted*, so flag those. RemoteOK often returns 0.
7. **Location handling.** Lever has `workplaceType` and Ashby has `isRemote`/`workplaceType`, both structured. Greenhouse gives only a free-text `location.name` (e.g. "Seattle, San Francisco, New York City"), so remote/US detection there has to parse that text.

## Sources

- Greenhouse Job Board API: https://developers.greenhouse.io/job-board.html (redirects to docs.greenhouse.io); live `GET boards-api.greenhouse.io/v1/boards/stripe/jobs?content=true` returned 784 jobs with `content`, `first_published`, `updated_at`, `absolute_url`.
- Lever Postings API: https://github.com/lever/postings-api; live response fields include `createdAt`, `workplaceType`, `salaryRange`, `hostedUrl`, `applyUrl`.
- Ashby Public Job Posting API: https://developers.ashbyhq.com/docs/public-job-posting-api; live `GET api.ashbyhq.com/posting-api/job-board/ashby?includeCompensation=true` confirmed the fields.
- Adzuna: https://developer.adzuna.com/docs/terms_of_service, https://developer.adzuna.com/docs/search ("we currently only provide a snipped of the job description"). US country support is confirmed only by third-party wrappers, so test with a key.
- USAJobs: https://developer.usajobs.gov/guides/terms-of-service, /guides/authentication, /guides/rate-limiting.
- Remotive: https://remotive.com/remote-jobs/api, https://github.com/remotive-com/remote-jobs-api.
- RemoteOK: https://remoteok.com/api (legal notice in the JSON payload).
- Arbeitnow: https://www.arbeitnow.com/api/job-board-api (`meta.terms`, `meta.info`), https://www.arbeitnow.com/blog/job-board-api.
- The Muse: https://www.themuse.com/developers/api/v2 returned 403 to automated fetch. Rate limits are from secondary sources, so unverified.
- Jooble: https://jooble.org/api/about, https://jooble.org/info/terms §4(i), §4(m).
- JSearch: https://www.openwebninja.com/api/jsearch, https://agents.openwebninja.com/manifest.json.
- LinkedIn User Agreement §8.2: https://www.linkedin.com/legal/user-agreement.
- Indeed Terms: https://www.indeed.com/legal (only partly readable; scraping ban found in the Smart Sourcing section, plus the IP clause in §D.5).
- Workable: no official public-board doc found. The `apply.workable.com/api/v1/widget/accounts/{name}` and `workable.com/api/accounts/{slug}` endpoints are known only from third-party write-ups.

## Open items

- Get an Adzuna key and confirm the `us` country path, the real rate limit, and `max_days_old`.
- Confirm The Muse's terms and limits in a browser.
- Build the starting list of companies to watch (US + remote tech employers on Greenhouse, Lever or Ashby that hire juniors).
