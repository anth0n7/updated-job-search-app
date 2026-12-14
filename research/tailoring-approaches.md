# Tailoring approaches and what each costs

Research for issue #64, under the Phase 2 map (#62). The question: to turn a Resume, Profile evidence, a Job Listing and its Match checklist into a Tailored Resume, should the app use a **single AI call**, a **fixed multi-step pipeline**, or a **tool-using agent loop**? Each shape is compared on Claude Haiku 5.5 and Claude Sonnet 5.5. Sources were checked on 2026-12-14. Prices change, so re-check the linked pages before relying on a number.

The settled rules from #62 limit the options: every Resume Change quotes evidence that code verifies, a requirement with no evidence becomes a gap prompt and never an edit, there is one tailoring run per Application, and the User waits on screen while it runs.

Labels used below: **[docs]** means a primary Anthropic page says it. **[repo]** means this codebase says it. **[estimate]** means my own arithmetic from stated assumptions. **[unverified]** means nobody has measured it yet.

## Answer in short

- **All three shapes are cheap on Haiku 5.5.** Per Tailored Resume, a single call costs about **$0.002**, a 3-step pipeline about **$0.003**, and an agent loop about **$0.005–0.007** with caching. On Sonnet 5.5 each costs about 20× more: about **$0.04**, **$0.06** and **$0.09–0.12**. A gap-prompt call costs about **$0.0005** on Haiku and **$0.009** on Sonnet. All of these are **[estimate]**.
- **The shape doesn't make tailoring honest. Code does.** The checks that enforce the honesty rule run on the model's structured answer whatever shape produced it. The current Match code already runs one of them: `quoteAppears` in `packages/core/src/verify-quote.ts`, plus one retry. That check rejected 443 of 443 altered quotes (#6). Tailoring needs three more checks, listed in section 4.
- **Latency is the deciding factor.** Every extra model call adds its own wait before the first token, and an agent makes 10–30 calls. Haiku with a single call should finish in roughly 10–20 s. A Sonnet agent could take 1.5–2 min. These timings are **[unverified]**: Anthropic only ranks the models as "Fastest" (Haiku) and "Fast" (Sonnet).
- **Recommendation:** use a **single structured-output call on Haiku 5.5 with thinking off**, then the code checks, then one retry for quotes that weren't found. This is the Match pattern reused through `aiGateway.askInTurn`. If an eval shows Haiku's wording is weak, keep the shape and switch the model to Sonnet 5.5. Move to a pipeline only if the single call measurably misses evidence. Don't use an agent. The full reasoning is in section 8.

## 1. Model facts

From the [pricing page](https://platform.claude.com/docs/en/about-claude/pricing) and the [models overview](https://platform.claude.com/docs/en/about-claude/models/overview) **[docs]**. The Haiku row matches `PRICES` above `MODEL` in `packages/core/src/ai-gateway.ts` **[repo]**.

| $ per MTok (= micro-USD per token)             | Input | 5-min cache write | Cache read   | Output | Batch in / out |
| ---------------------------------------------- | ----- | ----------------- | ------------ | ------ | -------------- |
| Haiku 5.5 (`claude-haiku-5-5`), prompts ≤ 100K | 0.10  | 0.125             | 0.01 (0.1×)  | 0.50   | 0.05 / 0.25    |
| Sonnet 5.5 (`claude-sonnet-5-5`)               | 2.00  | 2.50              | 0.10 (0.05×) | 10.00  | 1.00 / 5.00    |

- **Comparative latency:** Haiku 5.5 is "Fastest" and described as "For high-volume, latency-sensitive tasks such as classification, extraction, and routing". Sonnet 5.5 is "Fast" and described as "The best combination of speed and intelligence". Neither page gives tokens per second **[docs]**.
- **Haiku 5.5 long prompts:** prompts over 100K tokens pay 5× **[docs]**. No shape below comes near that (section 2).
- **Turning thinking off:**
  - Haiku 5.5 accepts `thinking: {type: "disabled"}` at effort `high` or below, which is what the gateway sends **[repo]**. The thinking page warns: "With thinking off, the model can skip a tool call it needs when you also request JSON output" ([thinking](https://platform.claude.com/docs/en/build-with-claude/thinking)) **[docs]**. That matters for an agent on Haiku.
  - Sonnet 5.5 **rejects `disabled` with a 400**. Its lowest setting is `thinking: {type: "between_tools"}`, accepted at effort `high` or below. "Without tools, the response contains only text" ([thinking](https://platform.claude.com/docs/en/build-with-claude/thinking)) **[docs]**.
  - So the gateway's `messageParams` would need a per-model thinking setting before it could send Sonnet anything **[repo]**.
- **Forced tool choice:** Sonnet 5.5 returns a 400 for forced `tool_choice` (`any` or `tool`). Use `auto` or structured outputs instead (claude-api skill reference, 2026-11-03). Tool use also adds a hidden system prompt of 286 tokens on both models with `auto` ([pricing: tool use](https://platform.claude.com/docs/en/about-claude/pricing#tool-use-pricing)) **[docs]**.
- **Prompt caching:**
  - A prefix only caches if it is byte-identical, in the order tools, then system, then messages.
  - The minimum cacheable prefix is 512 tokens on both models (claude-api skill; [prompt caching](https://platform.claude.com/docs/en/build-with-claude/prompt-caching)).
  - A 5-minute write costs 1.25× and pays for itself after one read **[docs]**.
  - The gateway puts `cache_control` on the system block only **[repo]**.
- **Structured outputs** (`output_config.format`, the same mechanism the gateway uses through `zodOutputFormat`) "guarantee schema-compliant responses through constrained decoding" ([structured outputs](https://platform.claude.com/docs/en/build-with-claude/structured-outputs)) **[docs]**. Some details:
  - A schema's first use adds grammar compile latency, and the compiled grammar is cached for 24 hours.
  - The SDK helpers strip `minLength`, `maximum` and similar constraints from the schema sent to the API, and re-check them in your code.
  - Changing `output_config.format` invalidates the prompt cache.
- **The Batch API doesn't fit.** "Most batches" finish within 1 hour, with results within 24 hours (#3 research, [batch processing](https://platform.claude.com/docs/en/build-with-claude/batch-processing)) **[docs]**. The User is waiting on screen, so all costs below use standard prices.

## 2. How big the inputs are

The sizes come from the Match code in `packages/core/src/match-scorer.ts` **[repo]**:

- **Caps:** `MAX_RESUME_CHARS = 20_000`, `MAX_PROFILE_CHARS = 20_000`, and `MAX_DESCRIPTION_LENGTH = 20_000` (`packages/shared/src/job-listings.ts`).
- **Match instructions:** the prompt in `instructionsFor` is about 3,800 characters.
- **Demo Resume:** the Demo Account's redacted Resume (`demo-seed/sample-user.ts`) is 1,234 characters.
- **Demo Job Listings:** the 30 demo listings are 160–408 characters each. They are deliberately short, so I don't use them as typical.
- **Match checklist:** at most 10 requirements, each with a listing quote and an evidence quote.

**Converting characters to tokens:** Anthropic says 1M tokens is "roughly … 2.5M Unicode characters on the current tokenizer" ([models overview](https://platform.claude.com/docs/en/about-claude/models/overview)) **[docs]**, so I use 2.5 characters per token. That is a high estimate for plain English. Issue #6 measured **$0.00065 per Match** on Haiku, which suggests real Match prompts are smaller than this ratio predicts. So read the token figures below as conservative. Re-baseline with `messages.count_tokens` on real data before fixing caps.

| Input to tailoring                                   | Typical                                  | At the caps          | Basis                                                                                  |
| ---------------------------------------------------- | ---------------------------------------- | -------------------- | -------------------------------------------------------------------------------------- |
| Tailoring instructions (honesty rules, change kinds) | 1,500 tok                                | 1,500                | the same length as the Match prompt, 3,800 chars **[estimate]**                        |
| Resume, redacted                                     | 2,000 tok (5,000 chars, about 1–2 pages) | 8,000                | `MAX_RESUME_CHARS`                                                                     |
| Profile lines                                        | 800 tok (2,000 chars)                    | 8,000                | `MAX_PROFILE_CHARS`                                                                    |
| Job Listing                                          | 2,000 tok (5,000 chars)                  | 8,000                | `MAX_DESCRIPTION_LENGTH`                                                               |
| Match checklist as compact JSON                      | 1,000 tok (10 × about 250 chars)         | 1,000                | `aiChecklist` shape                                                                    |
| Structured-output format prompt                      | about 200 tok                            | about 200            | **[unverified]**: the docs say an extra system prompt is added but don't give its size |
| **Total input**                                      | **about 7,500 tok**                      | **about 26,700 tok** | well under Haiku's 100K threshold                                                      |

**Output of one full tailoring:**

- Each Resume Change carries the requirement it answers, the section, the "before" line, the "after" text, a reason, an evidence quote and that quote's source. That comes to about 600 characters, or **about 250 tokens**.
- A typical run has 8 changes plus about 3 gap prompts, for **about 2,300 output tokens**. The range is 1,200–4,000 **[estimate]**.
- The gateway's `MAX_OUTPUT_TOKENS = 4_000` **[repo]** would cover a typical run but would cut off a large one. Tailoring should set `maxOutputTokens` of about 6,000.

## 3. Cost per Tailored Resume

All figures use the typical sizes above. Prices are $ per MTok, so `tokens × price ÷ 1,000,000` gives dollars. Everything in this section is **[estimate]**.

### A. Single AI call

One request carries the instructions, Resume, Profile, Job Listing and checklist, and gets back all Resume Changes and gap prompts as structured output. Code then checks every quote. If any quote isn't found, a second call re-asks for just those quotes, as Match does in `withQuotesRetried`.

|                                                                                      | Haiku 5.5                            | Sonnet 5.5                     |
| ------------------------------------------------------------------------------------ | ------------------------------------ | ------------------------------ |
| Input 7,500 tok                                                                      | 7,500 × 0.10 = $0.00075              | 7,500 × 2 = $0.0150            |
| Output 2,300 tok                                                                     | 2,300 × 0.50 = $0.00115              | 2,300 × 10 = $0.0230           |
| **One call**                                                                         | **$0.0019**                          | **$0.038**                     |
| Quote retry, when needed: 10,100 in (input + first answer + list), 400 out, uncached | 10,100 × 0.10 + 400 × 0.50 = $0.0012 | 10,100 × 2 + 400 × 10 = $0.024 |
| **With retry (worst case)**                                                          | **$0.0031**                          | **$0.062**                     |

On Sonnet, `between_tools` means a call with no tools does no up-front thinking. If adaptive thinking were left on instead, add an unknown amount: 1,000–3,000 thinking tokens would cost another $0.01–0.03 **[unverified]**.

### B. Fixed pipeline of 3 calls: map, write, check

1. **Map:** for each checklist requirement, find the evidence or mark it as a gap.
2. **Write:** draft a Resume Change for each requirement that has evidence.
3. **Check:** an AI judge reads each change against its evidence and flags any overclaiming.

Code checks the quotes between steps. All three calls share a cached prefix P of about 7,000 tokens (everything except each step's own instructions). Each step adds about 500 tokens of uncached instructions.

| Call      | Cache write | Cache read | Uncached input              | Output    |
| --------- | ----------- | ---------- | --------------------------- | --------- |
| 1 Map     | 7,000       | 0          | 500                         | 800       |
| 2 Write   | 0           | 7,000      | 500 + 800 plan = 1,300      | 2,000     |
| 3 Check   | 0           | 7,000      | 500 + 2,000 changes = 2,500 | 500       |
| **Total** | **7,000**   | **14,000** | **4,300**                   | **3,300** |

- **Haiku:** 7,000 × 0.125 + 14,000 × 0.01 + 4,300 × 0.10 + 3,300 × 0.50 = 0.000875 + 0.00014 + 0.00043 + 0.00165 = **$0.0031**
- **Sonnet:** 7,000 × 2.5 + 14,000 × 0.10 + 4,300 × 2 + 3,300 × 10 = 0.0175 + 0.0014 + 0.0086 + 0.033 = **$0.061**

The cache only helps if P sits in the system block, which is the block the gateway marks.

### C. Tool-using agent loop

The model gets tools such as `search_resume`, `verify_quote`, `propose_change`, `add_gap_prompt` and `finish`, and decides its own steps.

- **Starting context:** the 7,500-token input, plus about 1,000 tokens of tool definitions, plus the 286-token tool system prompt, for about 8,800 tokens.
- **Each turn** adds about 300 tokens (a `tool_use` block plus a `tool_result` block) and writes about 250 output tokens (the call plus a short progress note).
- **I assume 15 turns.** The realistic range is 10–30.

The whole context is resent on every turn:

- Total input = Σ₀¹⁴ (8,800 + 300k) = 15 × 8,800 + 300 × 105 = **163,500 tokens**.
- With automatic caching, each turn reads the earlier prefix from cache and writes only the new tail. That gives about 8,800 + 14 × 300 = **13,000 written** and 163,500 − 13,000 = **150,500 read**.
- Output is 15 × 250 = **3,750 tokens**.

|                                                            | Haiku 5.5                | Sonnet 5.5            |
| ---------------------------------------------------------- | ------------------------ | --------------------- |
| Cache writes 13,000                                        | $0.0016                  | $0.0325               |
| Cache reads 150,500                                        | $0.0015                  | $0.0151               |
| Output 3,750                                               | $0.0019                  | $0.0375               |
| **With caching**                                           | **$0.0050**              | **$0.085**            |
| Plus thinking at about 200 tok/turn (3,000 × output price) | +$0.0015, so **$0.0065** | +$0.03, so **$0.115** |
| **Without caching** (163,500 × input + output)             | $0.018                   | $0.36                 |

On Haiku, thinking probably has to stay on for an agent, because of the warning about skipped tool calls in section 1. At 30 turns, the cached cost roughly doubles or triples.

### D. One gap-prompt call (one Resume Change from a User's answer)

The input is gap instructions (about 800 tokens), the Resume (2,000), the requirement and its listing quote (about 100), and the User's answer (about 150), for about **3,050 tokens**. The output is one Resume Change, about **300 tokens**.

- **Haiku:** 3,050 × 0.10 + 300 × 0.50 = 0.000305 + 0.00015 = **$0.00046**
- **Sonnet:** 3,050 × 2 + 300 × 10 = 0.0061 + 0.003 = **$0.0091**

If the answer arrives within 5 minutes and the prefix matches the tailoring call, the Resume part is a cache read and the cost drops further. I don't count on that.

### What the caps buy

The caps are in `AI_LIMITS_MICRO_USD` **[repo]**: the whole app $5/month, all Demo Accounts together $0.50, and the owner $3. #62 says the $5 cap stays until this research is done.

| Shape and model     | Per run                 | Runs per $5 (whole app) | Live demo runs per $0.50 |
| ------------------- | ----------------------- | ----------------------- | ------------------------ |
| Single call, Haiku  | $0.0019 (worst $0.0031) | about 2,600 (1,600)     | about 260 (160)          |
| Pipeline, Haiku     | $0.0031                 | about 1,600             | about 160                |
| Agent, Haiku        | $0.005–0.0065           | about 770–1,000         | about 77–100             |
| Single call, Sonnet | $0.038 (worst $0.062)   | about 130 (80)          | about 13 (8)             |
| Pipeline, Sonnet    | $0.061                  | about 80                | about 8                  |
| Agent, Sonnet       | $0.085–0.115            | about 45–60             | about 4–6                |

Any Haiku shape fits the budget easily. A Sonnet live run for every Demo Account would use up the demo budget after about 5–13 visitors a month.

## 4. Keeping edits grounded

These checks are the same whichever shape produces the Resume Changes, because they run on the structured answer.

1. **Structured output with a Zod schema** (as the gateway does now). The shape is guaranteed by constrained decoding **[docs]**. Code still parses with Zod and refuses an answer whose `stop_reason` isn't `end_turn` **[repo]**.
2. **Evidence quote must be found.** Use `quoteAppears(evidenceQuote, resume) || quoteAppears(evidenceQuote, profile)`, which is the current `evidenceFound`. #6 measured it: 2,158 of 2,160 formatting variations accepted, and 443 of 443 altered quotes rejected **[repo]**.
3. **The "before" text must be found in the Resume.** A change can only edit a line that exists. This rules out edits to invented sections. It isn't built yet.
4. **No new numbers.** Every number in the "after" text (`\d+%`, `$82`, `40,000`, "six") must appear in the "before" text or in the evidence quote. This is a cheap regex check over `words()`-normalized text. It isn't built yet.
5. **No new skills.** Any skill or technology term in the "after" text that isn't in the "before" text must appear in the evidence quote. One candidate list is the Profile's `skills`. Another is the capitalized or symbol-bearing words `words()` keeps (C++, Node.js). This catches the commonest invention: adding a tool from the Job Listing. It isn't built yet.
6. **One retry, then drop.** If a quote isn't found, re-ask for that quote once, as Match does. If it still isn't found, the change is dropped and its requirement becomes a gap prompt. Code enforces "no evidence, no edit", not the prompt.
7. **The model's own judgment is the weakest layer.** An AI checker (step 3 of the pipeline, or Anthropic's "evaluator-optimizer" pattern, where "one LLM call generates a response while another provides evaluation and feedback in a loop" ([Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)) **[docs]**) can catch overclaiming that code can't, such as "helped with" becoming "led". But it is a second opinion, not verification, and it costs a call. Checks 2–6 are what make the honesty rule hold.
8. **The Citations API doesn't fit the current pattern.** Citations "are guaranteed to contain valid pointers to the provided documents", and `cited_text` "does not count toward output tokens". But "Citations cannot be used together with structured outputs … the API returns a 400 error" ([citations](https://platform.claude.com/docs/en/build-with-claude/citations)) **[docs]**. Using citations would mean giving up the schema and parsing free text into Resume Changes. The existing quote check already gives the same guarantee while keeping the schema.

Two things are specific to the shape:

- **Agent:** the honesty checks can run inside the loop, as a `verify_quote` tool, so the model fixes its own quotes. But code must still re-check everything at the end, because the model could skip the tool. The Haiku thinking-off warning makes that a real risk.
- **Pipeline:** it can check between steps, so a gap is decided before any wording is written.

## 5. Latency (the User is waiting)

The claude-api skill's latency guide gives the model: **task time = calls × time to first token + output tokens ÷ output speed + everything else.** Anthropic publishes no time to first token or output speed for these models, so the speeds below are **assumptions to be measured**. I assume Haiku at about 150 output tokens/s with about 1 s to first token, and Sonnet at about 70 tokens/s with about 2 s **[unverified]**.

| Shape                                              | Haiku 5.5                 | Sonnet 5.5                |
| -------------------------------------------------- | ------------------------- | ------------------------- |
| Single call (1 call, 2,300 out)                    | 1 + 2,300/150 ≈ **16 s**  | 2 + 2,300/70 ≈ **35 s**   |
| + quote retry                                      | about +4 s                | about +8 s                |
| Pipeline (3 calls, 3,300 out)                      | 3 + 3,300/150 ≈ **25 s**  | 6 + 3,300/70 ≈ **53 s**   |
| Agent (15 calls, 3,750 out + about 3,000 thinking) | 15 + 6,750/150 ≈ **60 s** | 30 + 6,750/70 ≈ **2 min** |

Constraints from the repo:

- The gateway's `CALL_TIMEOUT_MS = 60_000`, and a turn lasts at most `TURN_MS` = 2.5 min **[repo]**. A Sonnet single call that writes 4,000 tokens would be close to the 60 s timeout. An agent can't fit inside one `askInTurn`, which is one call plus one retry.
- Streaming the answer and showing changes as they arrive would hide most of the wait in a single call. That needs the gateway to support streaming, which it doesn't today **[repo]**.

## 6. How easy each shape is to explain in a junior full-stack interview

- **Single call:** easiest. "One prompt, a Zod schema for the answer, code that checks every quote, and one retry. It's the same pattern as Match scoring, through the same gateway that reserves spend before each call." Every part can be unit-tested with a fake `AnthropicClient`. It is also the simplest tier in Anthropic's guidance: "we recommend finding the simplest solution possible, and only increasing complexity when needed" ([Building effective agents](https://www.anthropic.com/engineering/building-effective-agents)) **[docs]**.
- **Pipeline:** moderate. It is "prompt chaining", which Anthropic calls "ideal for situations where the task can be easily and cleanly decomposed into fixed subtasks" **[docs]**. It is easy to draw as three boxes, each testable alone. But the candidate has to justify why three calls beat one, which needs an eval that shows it.
- **Agent:** hardest to defend, and the easiest to make sound impressive. It needs a loop, tool schemas, a stopping condition, a cap on turns, and a cost reservation for an unknown number of calls; the gateway reserves one call at a time **[repo]**. Anthropic: "Agentic systems often trade latency and cost for better task performance", and agents are "systems where LLMs dynamically direct their own processes" **[docs]**. Here the checklist already lists the requirements to address, so the task isn't open-ended. An interviewer asking "why an agent?" would have no strong answer.

## 7. Options at a glance

All costs and latencies are **[estimate]**. Latencies also rest on the **[unverified]** speeds in section 5.

| Option                     | Calls per run | Cost per Tailored Resume         | Gap-prompt call | Wait, roughly                        | Grounding                                                  | Interview story                  | Gateway changes needed                                             |
| -------------------------- | ------------- | -------------------------------- | --------------- | ------------------------------------ | ---------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------ |
| **Single call, Haiku 5.5** | 1 (+1 retry)  | **$0.0019** (≤ $0.0031)          | $0.0005         | about 16–20 s                        | the code checks in section 4                               | Easiest: the Match pattern again | `maxOutputTokens` about 6,000                                      |
| Single call, Sonnet 5.5    | 1 (+1 retry)  | $0.038 (≤ $0.062)                | $0.009          | about 35–45 s, near the 60 s timeout | same                                                       | Easy                             | per-model `PRICES`, thinking `between_tools`, timeout or streaming |
| Pipeline, Haiku 5.5        | 3             | $0.0031                          | $0.0005         | about 25 s                           | same + checks between steps + AI judge                     | Moderate                         | cached prefix in system; 3 reservations                            |
| Pipeline, Sonnet 5.5       | 3             | $0.061                           | $0.009          | about 53 s                           | same                                                       | Moderate                         | as Sonnet single, plus the above                                   |
| Agent loop, Haiku 5.5      | 10–30         | $0.005–0.0065 (no cache: $0.018) | $0.0005         | about 1 min                          | same + checks inside the loop; thinking-off may skip tools | Hard to justify                  | a new loop, turn cap, multi-call reservation                       |
| Agent loop, Sonnet 5.5     | 10–30         | $0.085–0.115 (no cache: $0.36)   | $0.009          | about 2 min                          | same                                                       | Hard to justify                  | all of the above                                                   |

## 8. Recommendation

**Build the single call on Haiku 5.5, thinking off, with structured output, the code checks in section 4, and one quote retry.**

- **It is the cheapest option.** About $0.002 per Tailored Resume, or about 2,600 per $5, means tailoring hardly touches the existing cap. A live Demo run costs about a fifth of a cent, so one per Demo Account fits the $0.50 demo budget.
- **It is the fastest option.** Roughly 16 s, so the User waits once and not for a loop.
- **It reuses proven code.** `askInTurn`'s one-turn lock suits "one tailoring run per Application", and `quoteAppears` and the retry are already tested. The honesty rule rests on code checks, which don't depend on the shape, so a more complex shape buys no extra honesty.
- **It is the clearest interview story**, and it follows Anthropic's own advice to start simple.

**When to step up:**

1. **The wording is weak but the evidence is right:** switch the model to Sonnet 5.5 and keep the shape. At about $0.04 per run, the whole-app cap covers about 130 Tailored Resumes a month. The gateway would need per-model prices and the `between_tools` thinking setting.
2. **The single call misses evidence or writes changes for gaps:** split it into map, then write. Only do this if an eval shows the split fixes it.
3. **Don't build an agent loop.** It costs about 2–3.5× more on the same model, makes the User wait 3–4× longer, and is harder to cap inside the gateway. It also solves a problem this task doesn't have: the checklist already says which requirements to address.

**Before #66 decides:**

- Run a small eval: about 10 real pairs of Resume and Job Listing, single call on Haiku against single call on Sonnet.
- From that eval, record each run's `usage` (to replace the token estimates) and its wall-clock time (to replace the assumed speeds).
- Count how many changes each run loses to checks 2–5.

## Not verified

- **Token counts** use 2.5 characters per token from Anthropic's context-window note. #6's measured $0.00065 per Match suggests real counts are lower. Nothing has been counted with `count_tokens`.
- **Typical Resume and Job Listing lengths** (5,000 characters each), **output per Resume Change** (about 250 tokens) and **changes per run** (8) are assumptions. The demo seed data is too short to measure them.
- **The size of the structured-output system prompt** isn't published.
- **Output speeds and time to first token** for Haiku 5.5 and Sonnet 5.5 aren't published. Only "Fastest" and "Fast" are.
- **Agent turn counts** (10–30) and **thinking tokens per turn** are guesses. Nothing has been prototyped.
- **Whether a Sonnet single call stays under the gateway's 60 s timeout** at 4,000 output tokens hasn't been measured.
- **Whether the "before" text, number and new-skill checks (section 4, checks 3–5) catch invented content without rejecting honest rewording** hasn't been tested. They need a stress test like the one `verify-quote` had.
