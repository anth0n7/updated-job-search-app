# AI cost per Match, and free alternatives to Claude Haiku

Research for issue #3. Sources were checked on 2026-11-18. Prices change often, so re-check the linked pages before you rely on a number.

## Answer in short

- **Use Claude Haiku 5.5 (`claude-haiku-5-5`) with thinking turned off, the Primary Resume as a cached prefix, and the Batch API for scheduled scoring.** One Match costs about **$0.00012–0.00024**, which is **$0.12–0.24 per 1,000 Matches**. For the owner, that comes to **under $0.40/month at 50 new Job Listings a day** and **under $1.50/month at 200 a day**.
- At these prices, cost isn't what limits the choice. The things to manage are how many tokens go into each Match, and whether a model's terms let the app send it resumes.
- **The Gemini free tier is ruled out for resumes.** Google's terms say free-tier prompts are used to improve its products and may be read by human reviewers, and they tell you not to send personal information.
- **Cloudflare Workers AI is the one free option whose terms are clean.** It promises no training on your data and gives 10,000 free Neurons a day, which covers roughly 290–500 Matches a day on a small open model. Its quality against Haiku is unproven, so treat it as a fallback that needs an eval first.
- **An embedding pre-filter is optional at one User's scale.** Turn it on only when there are many Users, or as a cheap way to rank and do Loose Matches. Voyage gives 200M free tokens, and pgvector is already available.
- **Cap AI spend with two layers.** The app keeps its own usage ledger and checks a budget for each account. Behind that, a separate Anthropic workspace for the Demo Account has its own spend limit. The Demo Account's Matches are scored once, when its data is seeded, and are never scored again when it resets.

## 1. Claude Haiku 5.5 pricing (primary source: Anthropic)

From the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) and the [prompt caching docs](https://platform.claude.com/docs/en/build-with-claude/prompt-caching):

| Haiku 5.5, prompts ≤ 100K tokens | $ / MTok |
|---|---|
| Base input | $0.10 |
| 5-minute cache write (1.25×) | $0.125 |
| 1-hour cache write (2×) | $0.20 |
| Cache hit / refresh (0.1×) | $0.01 |
| Output | $0.50 |
| Batch input / output (−50%) | $0.05 / $0.25 |

- Prompts over 100K tokens cost 5× more ($0.50 / $2.50). A Match prompt is about 3–4K tokens, so this never applies. ([pricing: long context](https://platform.claude.com/docs/en/about-claude/pricing#long-context-pricing))
- "These multipliers stack with other pricing modifiers, including the Batch API discount." ([pricing](https://platform.claude.com/docs/en/about-claude/pricing)) In other words, caching and Batch can be combined.
- The minimum prompt length that can be cached on Haiku 5.5 is **512 tokens**. A shorter prompt simply isn't cached, and no error is returned ([prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). An instructions + Primary Resume prefix of about 1.8K tokens clears that easily.
- The cache needs a **byte-identical prefix**: tools, then system, then messages. Any change at or before the breakpoint is a cache miss ([prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)). So keep the scoring instructions frozen, put the Primary Resume next, and put the Job Listing after the breakpoint.
- Cache hits are not counted against ITPM rate limits ([rate limits: cache-aware ITPM](https://platform.claude.com/docs/en/api/rate-limits)).
- Batch API: up to 100,000 requests per batch. "most batches completing within 1 hour", and results come back within 24 hours. Requests that expire are not billed. Because batches can take longer than 5 minutes, the docs suggest the **1-hour cache** when batch requests share context ([batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)). The docs don't promise cache hits inside a batch, so the numbers below show both the best case and the worst case.
- **Thinking is a cost trap.** On Haiku 5.5, adaptive thinking is on by default at `medium` effort. Thinking tokens are billed as output. Scoring a Match is a classification task, so send `thinking: {type: "disabled"}`, which is allowed at effort `high` or below. Otherwise output could grow from about 150 tokens to over 1,000, and the cost per Match would be about 4× higher. (Source: the Anthropic `claude-api` skill reference, dated 2026-11-03, for the Haiku 5.5 thinking rules. Confirm with one test call and check `usage.output_tokens`.)
- Rate limits on the Start tier for Haiku 5.5 are 4,000 RPM, 2M ITPM and 400K OTPM, far above what this app needs. The Start tier has a $500/month spend cap. You can set a lower **organization or per-workspace spend limit** yourself; once a limit is reached, requests fail with HTTP 400 `invalid_request_error` ([rate limits: spend limits, workspaces](https://platform.claude.com/docs/en/api/rate-limits)).
- Data: "By default, we will not use your inputs or outputs from our commercial products" to train models ([Anthropic privacy center](https://privacy.claude.com/en/articles/7996868-is-my-data-used-for-model-training)). Batch data is kept for 29 days, and Batch is not eligible for zero data retention ([batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)).

## 2. Tokens and cost per Match

Assumptions: scoring instructions about 300 tokens, Primary Resume about 1,500 tokens (so a cached prefix of about 1,800), Job Listing 1,000–2,000 tokens (1,500 used below), output about 150 tokens (a score plus a short explanation, structured output, thinking off). Count the real numbers with `messages.count_tokens` once real data exists.

| Mode | Cached prefix | Job Listing | Output | **Per Match** |
|---|---|---|---|---|
| Standard, no cache | 1,800 × $0.10 | 1,500 × $0.10 | 150 × $0.50 | **$0.000405** |
| Standard + cache hit | 1,800 × $0.01 | 1,500 × $0.10 | 150 × $0.50 | **$0.000243** |
| Batch, no cache hit (worst case) | 1,800 × $0.05 | 1,500 × $0.05 | 150 × $0.25 | **$0.000203** |
| Batch + cache hit (best case) | 1,800 × $0.005 | 1,500 × $0.05 | 150 × $0.25 | **$0.000122** |

(All prices are per MTok.) Writing the cache once per run costs 1,800 × $0.20/MTok, about $0.0004, so roughly $0.01 a month for a daily run. That's negligible. The range of Job Listing sizes (1–2K tokens) moves each row by about ±$0.00005.

### Monthly cost for one User (30 days)

| New Job Listings / day | Matches / month | Standard + cache | Batch (worst → best) | Standard, no cache |
|---|---|---|---|---|
| 50 | 1,500 | **$0.36** | $0.30 → $0.18 | $0.61 |
| 200 | 6,000 | **$1.46** | $1.22 → $0.73 | $2.43 |

Even the worst case, 200 a day with no caching or batching, is $2.43 a month. That fits the owner's budget of "a few dollars a month".

**What actually drives cost:** each Match is a pair of one User and one Job Listing, so cost grows as Users × Job Listings that pass each User's Profile. Ten real Users at 200 a day would come to about $15 a month uncapped. That is the reason for the caps in section 5, and the point at which the embedding pre-filter in section 4 starts to pay off.

**Caching across Users:** each User's Primary Resume becomes its own cache entry. To keep the prefix warm, score each User's Job Listings in a burst, grouped by User, rather than interleaving Users.

## 3. Free and cheaper alternatives

| Option | Price / free allowance | Do they train on or keep your data? | Fit for resumes |
|---|---|---|---|
| **Gemini API free tier** (e.g. `gemini-2.5-flash-lite`, `gemini-3.1-flash-lite`, `gemini-3.5-flash-lite`) | Free. Live limits are shown only in AI Studio ([rate limits](https://aistudio.google.com/docs/rate-limits)) | **Yes.** "Used to improve our products: Yes" on the free tier ([pricing](https://aistudio.google.com/docs/pricing)). The terms say "human reviewers may read, annotate, and process your API input and output" and "Do not submit sensitive, confidential, or personal information to the Unpaid Services" ([terms](https://aistudio.google.com/docs/terms)). Only paid services may be offered to users in the EEA, UK or Switzerland. | **No** |
| Gemini paid (`gemini-2.5-flash-lite`) | $0.10 / $0.40, batch $0.05 / $0.20 ([pricing](https://aistudio.google.com/docs/pricing)). Newer Flash-Lite models cost $0.25–0.30 input. `gemini-2.5-flash-lite` is being phased out: from 2026-12-01, `gemini-2.5-flash` requests are routed to 3.5 Flash-Lite, so expect 2.5 Flash-Lite to follow. | Paid tier: no training, prompts kept for a limited time for abuse checks only ([terms](https://aistudio.google.com/docs/terms)) | Yes, but it costs about the same as Haiku 5.5, so there's no reason to switch |
| **Groq** | `openai/gpt-oss-20b` $0.075 / $0.30, `gpt-oss-120b` $0.15 / $0.60 ([models](https://console.groq.com/docs/models)). The free-plan limits are not public. The docs list only Developer-plan limits and point you to your console ([rate limits](https://console.groq.com/docs/rate-limits)). One third-party source cites about 1,000 RPD / 200K TPD for gpt-oss-120b, which would be about 60 Matches a day (not verified). | "By default, Groq does not retain customer data for inference requests". It may keep abuse logs for up to 30 days, which you can opt out of, and zero data retention is available. The docs don't say whether Groq trains on your data ([your data](https://console.groq.com/docs/your-data)). | Plausible. Free capacity is small and the training question is open |
| **OpenRouter `:free` models** | 20 RPM. **50 requests a day** if you have bought less than $10 of credits all time, 1,000 a day after that ([limits](https://openrouter.ai/docs/api-reference/limits)) | Each provider sets its own policy. Free and paid models have separate privacy settings. If you opt out of training, OpenRouter "will not route to providers that train", "but there are exceptions" ([privacy](https://openrouter.ai/docs/features/privacy-and-logging)) | Risky. 50 a day is too few, and the data route is hard to pin down |
| **Cloudflare Workers AI** | **10,000 free Neurons a day**, then $0.011 per 1,000 Neurons. For example `@cf/google/gemma-4-26b-a4b-it` costs $0.10 / $0.30 and `@cf/qwen/qwen3-30b-a3b-fp8` costs $0.051 / $0.335 per MTok ([pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)). The free allowance is worth about $0.11 a day, which is about **290 Matches a day (Gemma) or 500 a day (Qwen)** at 3.3K in and 150 out. | "Cloudflare does not use Customer Content processed by Workers AI to train AI models" ([data usage](https://developers.cloudflare.com/workers-ai/platform/data-usage/)) | **Yes.** The best free fallback, pending a quality check |
| Local open models (Ollama / llama.cpp) | $0 in API fees, but you need a machine that runs all the time with enough RAM or a GPU. Free hosting tiers can't run a model of about 8B parameters or more. | Data never leaves the machine | Only if the app runs on the owner's own hardware |

**Quality:** none of these providers publishes a benchmark for this task (judging how well a resume fits a job). Small open models (gpt-oss-20b, Qwen3-30B-A3B, Gemma) are usually fine at structured scoring but less reliable on calibration and on short explanations that are actually grounded in the resume. **Recommendation:** build a small eval before switching away from Haiku. The owner hand-scores about 30 real pairs of Primary Resume and Job Listing, then compares each model's score and explanation on that set. At about $0.0002 per Match, running the eval on Haiku costs less than one cent.

## 4. Embeddings for a cheap pre-filter

Plan: embed each Job Listing once (the embedding is shared by all Users, because Job Listings are public data). Embed each User's Primary Resume once, and again whenever it changes. Compare them in Postgres by cosine distance and send only the top-K pairs, or the pairs above a threshold, to Haiku. This also gives a rough ranking for Loose Matches (from the Profile) without any LLM call.

- **pgvector** 0.8.7: `<=>` is cosine distance, with HNSW and IVFFlat indexes. Indexes support up to 2,000 dimensions for `vector` and 4,000 for `halfvec` ([pgvector README](https://github.com/pgvector/pgvector)).
- **Voyage AI** (the embeddings provider Anthropic recommends): `voyage-4-lite` costs $0.02/MTok and `voyage-4` $0.06/MTok, **with 200M free tokens** ([pricing](https://docs.voyageai.com/docs/pricing)). That is enough to embed about 130K Job Listings for free. Its pricing page doesn't cover data use, so check the terms before sending resumes.
- **Cloudflare Workers AI**: `@cf/google/embeddinggemma-2` costs $0.0017/MTok, `@cf/baai/bge-m3` $0.012/MTok and `@cf/baai/bge-small-en-v1.5` $0.020/MTok. These come out of the same 10K-Neuron daily free allowance, and Cloudflare doesn't train on the data ([pricing](https://developers.cloudflare.com/workers-ai/platform/pricing/)).
- **Gemini embeddings** (`gemini-embedding-001`, `gemini-embedding-2`): free tier available, paid $0.15–0.20/MTok. The free tier is used to improve Google's products ([pricing](https://aistudio.google.com/docs/pricing)). That's acceptable for public Job Listings but **not for resumes**, and the resume and the listings must be embedded with the same model. So Gemini free embeddings are out too.
- **Local, in Node**: Transformers.js has a `feature-extraction` / sentence-similarity pipeline ([docs](https://huggingface.co/docs/transformers.js/index)). A small model such as bge-small (384 dimensions) runs on the CPU for $0. The intro page describes running in the browser; Node server-side use wasn't confirmed on that page.

**Is it worth it?** For one User at 200 a day, a pre-filter that cuts Haiku calls in half saves about $0.70 a month. That isn't worth the complexity at the start. It becomes worth it with many Users, as a way to keep each account under its AI budget, or when the app needs instant ranking before the batch run finishes.

## 5. A per-account AI usage cap

1. **Ledger.** Add an `ai_usage` table with columns account, date, model, input / cache-read / cache-write / output tokens, and cost in micro-dollars. Fill it from each response's `usage`, or from each batch result. Compute cost from a price table kept in config.
2. **Budget check before work is queued.** Each account has a monthly budget, for example $1 for a real User and unlimited (or $5) for the owner. The Match scorer checks the ledger before queueing Job Listings. Once the budget is used up, it stops sending new Job Listings to the model, shows them as "not yet scored" or ranks them by embedding only, and resets on the first of the month.
3. **Demo Account.** Score its sample data **once, when it is seeded**, and store those Matches as fixtures, so the periodic reset doesn't re-score anything. Anything a visitor can trigger, such as adding a Job Listing by hand or re-scoring, gets a small daily cap on the shared account (for example 20 Matches a day), plus a rate limit per IP. Because the account is shared, the cap belongs to the account, not to each visitor.
4. **A hard backstop outside the app.** Give the Demo Account its own API key in a **separate Anthropic workspace** with a low spend limit, for example $1 a month. Set an organization-wide spend limit of a few dollars as well. If the app's own check has a bug, Anthropic still refuses requests over the limit with HTTP 400 `invalid_request_error`, "You have reached your specified workspace API usage limits" ([rate limits](https://platform.claude.com/docs/en/api/rate-limits)). The scorer should treat that error as "budget exhausted", not as a failure to retry.

## Things that affect other planning decisions

- **Matches can be scored by a scheduled job.** Batch scoring with "most within 1 hour" fits a nightly or periodic Saved Search run. Showing a score instantly when a User adds a Job Listing by hand would need a separate request outside Batch, at about 2× the cost, which is still a fraction of a cent.
- **Thinking must be turned off explicitly** on Haiku 5.5. Its default is adaptive thinking at `medium` effort, which would quietly multiply the output tokens.
- **Resumes are personal data.** Any provider whose free tier trains on prompts (Gemini) is ruled out for anything that includes a Primary Resume. Public Job Listings are less sensitive.
- **Ranking can be cheap without an LLM.** Embeddings in pgvector can rank Job Listings and power Loose Matches, which reduces how much the core experience depends on LLM calls.
