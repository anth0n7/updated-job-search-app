import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { LIVE_MATCHES_PER_ADDRESS_PER_DAY, LIVE_MATCHES_PER_DEMO } from "@ardua/shared";
import type { AccountKind, ScoreRefusal } from "@ardua/shared";
import { and, count, eq, gt, gte, inArray, isNull, ne, sql, type SQL } from "drizzle-orm";
import type { z } from "zod";
import type { Clock } from "./clock.ts";
import type { Database, Tx } from "./db/client.ts";
import { aiUsage, demoIpCounts, users } from "./db/schema.ts";
import type { Logger } from "./log.ts";
import type { Viewer } from "./viewer.ts";

// The only path to Anthropic. Every call checks the spending limits and reserves the most it
// could cost before it runs, then records what it really cost. Nothing that was said (prompt,
// Resume text, answer) is stored or logged.

// How this app calls Haiku, for code that adds a use of it: the model is MODEL, its prices are PRICES,
// and messageParams turns thinking off. The SDK doesn't retry: a failed call is refused, and any second
// try is a new question with its own reservation. Answers are structured output: the question's Zod
// shape goes out as output_config.format, and an answer that stops early or doesn't fit it is refused.
const MODEL = "claude-haiku-5-5";
const MAX_OUTPUT_TOKENS = 4_000;
const CALL_TIMEOUT_MS = 60_000;

// How long one turn (see askInTurn) can last: its call, one retry, and saving what came of them.
// One still running after that belonged to a server that crashed.
const TURN_MS = 2 * CALL_TIMEOUT_MS + 30_000;

export const AI_LIMITS_MICRO_USD = { wholeApp: 5_000_000, allDemos: 500_000, owner: 3_000_000 } as const;

// Job Listings scored right away, ahead of time, for one User in 24 hours.
export const RIGHT_AWAY_PER_DAY = 60;
// About what's reserved for one Match. With less than this left, a User is at their limit.
const TYPICAL_RESERVATION_MICRO_USD = 4_000;

const DAY_MS = 24 * 60 * 60 * 1000;

// Millionths of a dollar per token, which is also dollars per million tokens. A prompt over
// 100K tokens is charged five times as much.
const PRICES = { input: 0.1, cacheWrite: 0.125, cacheRead: 0.01, output: 0.5 } as const;
// What a batch pays of those prices.
const BATCH_MULTIPLIER = 0.5;
const LONG_PROMPT_TOKENS = 100_000;
const LONG_PROMPT_MULTIPLIER = 5;

// The part of Anthropic's SDK the gateway uses, and what tests fake.
export interface AnthropicClient {
  createMessage(params: Anthropic.MessageCreateParamsNonStreaming): Promise<Anthropic.Message>;
  createBatch(requests: BatchRequest[]): Promise<{ id: string }>;
  // Whether every request in the batch has been answered, has failed, or has expired.
  batchEnded(id: string): Promise<boolean>;
  batchResults(id: string): Promise<AsyncIterable<BatchResult>>;
}

export type BatchRequest = Anthropic.Messages.BatchCreateParams.Request;
export type BatchResult = Anthropic.Messages.MessageBatchIndividualResponse;

// Demo Accounts use their own Anthropic key, which has its own spend limit.
export type AnthropicClients = Record<AccountKind, AnthropicClient>;

// The clients for the keys in the environment, or null without one (tests, previews).
export function anthropicFromEnv(): AnthropicClients | null {
  const key = process.env.ANTHROPIC_API_KEY;
  if (!key) return null;
  return { real: connect(key), demo: connect(process.env.ANTHROPIC_DEMO_API_KEY || key) };
}

function connect(apiKey: string): AnthropicClient {
  // No SDK retries: a reservation covers one call, and one that timed out may still be charged.
  const client = new Anthropic({ apiKey, maxRetries: 0, timeout: CALL_TIMEOUT_MS });
  const { batches } = client.messages;
  return {
    createMessage: (params) => client.messages.create(params),
    createBatch: (requests) => batches.create({ requests }),
    batchEnded: async (id) => (await batches.retrieve(id)).processing_status === "ended",
    batchResults: (id) => batches.results(id),
  };
}

type Purpose = (typeof aiUsage.$inferInsert)["purpose"];

export interface AiQuestion<T> {
  viewer: Pick<Viewer, "userId" | "kind">;
  purpose: Purpose;
  // Null for a question that isn't about one, such as reading a Resume.
  jobListingId: string | null;
  // For a Demo Account's live Match: the keyed hash of the client's address.
  ipHash?: string;
  // The same for every Job Listing a User asks about, so Anthropic caches it.
  instructions: string;
  messages: { role: "user" | "assistant"; content: string }[];
  // The shape the answer must have.
  answer: z.ZodType<T>;
  // Asked right away, ahead of the User opening the Job Listing: limited per day.
  isRightAway?: boolean;
  // The longest the answer may be. Defaults to MAX_OUTPUT_TOKENS.
  maxOutputTokens?: number;
}

export type AiAnswer<T> = { ok: true; answer: T; text: string } | { ok: false; refusal: ScoreRefusal };

// What a question asked in turn does, besides being asked.
export interface Turn<T, R> {
  // Checked under the lock, once no other turn is running: false if one already did this.
  stillNeeded(tx: Tx): Promise<boolean>;
  // Uses the answer, such as by saving it. The turn lasts until this is done.
  use(answer: { answer: T; text: string }): Promise<R>;
}

export interface AiGateway {
  ask<T>(question: AiQuestion<T>): Promise<AiAnswer<T>>;
  // As ask, but a User has one turn at a time for a purpose and Job Listing (if any), so two requests at
  // once don't both pay for one answer. The other is refused as in progress.
  askInTurn<T, R>(
    question: AiQuestion<T>,
    turn: Turn<T, R>,
  ): Promise<R | { ok: false; refusal: ScoreRefusal }>;
  // Whether a question of this User's would be asked now.
  standing(viewer: AiQuestion<unknown>["viewer"]): Promise<"ok" | "capped" | "paused">;
  // How many more of this User's Job Listings may be scored right away today (RIGHT_AWAY_PER_DAY).
  rightAwayLeftToday(userId: string): Promise<number>;

  // Batches, at half the price: each question is reserved for, then they're sent together, and hours
  // later their answers are read. Only for real Users.
  reserveForBatch(question: AiQuestion<unknown>): Promise<BatchReservation>;
  // Their cost is given back if Anthropic refuses them.
  sendBatch(
    questions: { id: string; usageId: string; question: AiQuestion<unknown> }[],
  ): Promise<{ ok: true; anthropicId: string } | { ok: false; refusal: ScoreRefusal }>;
  batchEnded(anthropicId: string): Promise<boolean>;
  // Each answer in a batch that has ended, as it's recorded in the ledger. `usageIds` are by question id;
  // an answer to any other is passed over.
  batchAnswers<T>(
    anthropicId: string,
    usageIds: Map<string, string>,
    answer: z.ZodType<T>,
  ): AsyncGenerator<{ id: string; result: BatchAnswer<T> }>;
  // Gives back what was reserved for questions that were never answered. Ones that may have been count
  // as spent instead.
  giveUp(usageIds: string[], options: { mayHaveRun: boolean }): Promise<void>;
}

type BatchReservation = { ok: true; usageId: string } | { ok: false; refusal: ScoreRefusal };
export type BatchAnswer<T> =
  { ok: true; answer: T; text: string } | { ok: false; reason: "failed" | "expired" };

export interface AiGatewayDeps {
  db: Database;
  clock: Clock;
  // Null when there is no Anthropic key: every question is refused as paused.
  clients: AnthropicClients | null;
  logger: Logger;
}

export function createAiGateway({ db, clock, clients, logger }: AiGatewayDeps): AiGateway {
  // Reserves a question's cost and gives what's needed to ask it, or says why it can't be.
  async function begin<T>(question: AiQuestion<T>, stillNeeded?: Turn<T, unknown>["stillNeeded"]) {
    if (!clients) return { ok: false as const, refusal: "paused" as const };
    const params = messageParams(question);
    const reservation = await reserve(db, question, maxCost(params), clock.now(), { stillNeeded });
    if (!reservation.ok) return reservation;
    return { ok: true as const, question, client: clients[question.viewer.kind], params, reservation };
  }

  async function ask<T>(question: AiQuestion<T>): Promise<AiAnswer<T>> {
    const begun = await begin(question);
    return begun.ok ? call(begun) : begun;
  }

  async function askInTurn<T, R>(question: AiQuestion<T>, turn: Turn<T, R>) {
    const begun = await begin(question, turn.stillNeeded);
    if (!begun.ok) return begun;
    try {
      const answer = await call(begun);
      return answer.ok ? await turn.use(answer) : answer;
    } finally {
      await endTurn(db, begun.reservation);
    }
  }

  async function call<T>({
    question,
    client,
    params,
    reservation,
  }: {
    question: AiQuestion<T>;
    client: AnthropicClient;
    params: Anthropic.MessageCreateParamsNonStreaming;
    reservation: Reservation;
  }): Promise<AiAnswer<T>> {
    let message: Anthropic.Message;
    try {
      message = await client.createMessage(params);
    } catch (err) {
      // An error reply means the call never ran. No reply (a timeout, a dropped connection)
      // means it may have, so its whole reservation counts as spent.
      if (err instanceof Anthropic.APIError && err.status !== undefined) await release(db, reservation);
      else await settle(db, reservation, { actualCostMicroUsd: reservation.maxCostMicroUsd });
      logCallFailed(logger, err, question.purpose);
      return { ok: false, refusal: isOurAccount(err) ? "paused" : "failed" };
    }

    await settle(db, reservation, usageOf(message));
    const parsed = parseAnswer(message, question.answer);
    if (!parsed) {
      logger.warn("ai_answer_unusable", { purpose: question.purpose, stopReason: message.stop_reason });
      return { ok: false, refusal: "failed" };
    }
    return { ok: true, ...parsed };
  }

  async function standing({ userId, kind }: AiQuestion<unknown>["viewer"]) {
    if (!clients) return "paused" as const;
    const now = clock.now();
    const over = async (limit: number, scope?: SQL) =>
      (await spentThisMonth(db, now, scope)) + TYPICAL_RESERVATION_MICRO_USD > limit;
    if (kind === "real" && (await over(await monthlyLimit(db, userId), eq(aiUsage.userId, userId)))) {
      return "capped" as const;
    }
    return (await over(AI_LIMITS_MICRO_USD.wholeApp)) ? ("paused" as const) : ("ok" as const);
  }

  async function reserveForBatch(question: AiQuestion<unknown>): Promise<BatchReservation> {
    if (!clients) return { ok: false, refusal: "paused" };
    const cost = Math.ceil(maxCost(messageParams(question)) * BATCH_MULTIPLIER);
    const reservation = await reserve(db, question, cost, clock.now(), { isBatch: true });
    return reservation.ok ? { ok: true, usageId: reservation.id } : reservation;
  }

  async function giveUp(usageIds: string[], { mayHaveRun }: { mayHaveRun: boolean }) {
    if (usageIds.length === 0) return;
    await db
      .update(aiUsage)
      .set({ status: mayHaveRun ? "settled" : "released" })
      .where(and(inArray(aiUsage.id, usageIds), eq(aiUsage.status, "reserved")));
  }

  async function sendBatch(questions: { id: string; usageId: string; question: AiQuestion<unknown> }[]) {
    const usageIds = questions.map((q) => q.usageId);
    try {
      if (!clients) throw new Error("No Anthropic key");
      const { id } = await clients.real.createBatch(
        questions.map((q) => ({ custom_id: q.id, params: messageParams(q.question) })),
      );
      await db.update(aiUsage).set({ anthropicId: id }).where(inArray(aiUsage.id, usageIds));
      return { ok: true as const, anthropicId: id };
    } catch (err) {
      const refused = err instanceof Anthropic.APIError && err.status !== undefined;
      await giveUp(usageIds, { mayHaveRun: !refused });
      logCallFailed(logger, err, "match");
      return { ok: false as const, refusal: isOurAccount(err) ? ("paused" as const) : ("failed" as const) };
    }
  }

  async function* batchAnswers<T>(anthropicId: string, usageIds: Map<string, string>, shape: z.ZodType<T>) {
    for await (const { custom_id: id, result } of await clients!.real.batchResults(anthropicId)) {
      const usageId = usageIds.get(id);
      if (!usageId) continue;
      if (result.type !== "succeeded") {
        // Anthropic charges only for the ones that succeeded.
        await giveUp([usageId], { mayHaveRun: false });
        const failed = result.type === "errored";
        if (failed) logger.warn("ai_batch_item_failed", { error: result.error.error.type });
        yield {
          id,
          result: { ok: false as const, reason: failed ? ("failed" as const) : ("expired" as const) },
        };
        continue;
      }
      const { message } = result;
      await settle(db, { id: usageId, inTurn: false }, { ...usageOf(message, BATCH_MULTIPLIER) });
      const parsed = parseAnswer(message, shape);
      if (!parsed) logger.warn("ai_answer_unusable", { purpose: "match", stopReason: message.stop_reason });
      yield {
        id,
        result: parsed ? { ok: true as const, ...parsed } : { ok: false as const, reason: "failed" as const },
      };
    }
  }

  return {
    ask,
    askInTurn,
    standing,
    rightAwayLeftToday: async (userId) =>
      Math.max(0, RIGHT_AWAY_PER_DAY - (await countRightAwayToday(db, userId, clock.now()))),
    reserveForBatch,
    sendBatch,
    // Only asked about batches that were sent, so there's a key.
    batchEnded: (anthropicId) => clients!.real.batchEnded(anthropicId),
    batchAnswers,
    giveUp,
  };
}

function messageParams(q: AiQuestion<unknown>): Anthropic.MessageCreateParamsNonStreaming {
  return {
    model: MODEL,
    max_tokens: q.maxOutputTokens ?? MAX_OUTPUT_TOKENS,
    // On by default for this model, at about four times the output cost.
    thinking: { type: "disabled" },
    system: [{ type: "text", text: q.instructions, cache_control: { type: "ephemeral" } }],
    messages: q.messages,
    output_config: { format: zodOutputFormat(q.answer) },
  };
}

function parseAnswer<T>(message: Anthropic.Message, shape: z.ZodType<T>): { answer: T; text: string } | null {
  if (message.stop_reason !== "end_turn") return null;
  const text = message.content.find((block) => block.type === "text")?.text ?? "";
  try {
    return { answer: shape.parse(JSON.parse(text)), text };
  } catch {
    return null;
  }
}

// Anthropic's message can quote the request back, so only the kind of error is logged.
function logCallFailed(logger: Logger, err: unknown, purpose: Purpose) {
  if (err instanceof Anthropic.APIError) {
    logger.warn("ai_call_failed", { purpose, error: err.name, status: err.status ?? null, type: err.type });
  } else {
    logger.error("ai_call_failed", err, { purpose });
  }
}

// Whether Anthropic refused because of our account rather than this call: out of credits, over
// its spend limit, or a bad key.
function isOurAccount(err: unknown): boolean {
  if (!(err instanceof Anthropic.APIError)) return false;
  if (err instanceof Anthropic.AuthenticationError) return true;
  if (err instanceof Anthropic.PermissionDeniedError) return true;
  // A spend cap is a 429 like any rate limit; only its code tells them apart.
  if (err.errorCode?.endsWith("spend_limit_reached")) return true;
  // Running out of prepaid credits is documented as a 402, but has also come back as a plain 400.
  return err.status === 402 || (err.status === 400 && /credit balance|usage limits/i.test(err.message));
}

// Costs ----------------------------------------------------------------------

const promptMultiplier = (tokens: number) => (tokens > LONG_PROMPT_TOKENS ? LONG_PROMPT_MULTIPLIER : 1);

// The most this call could cost. A token is at least one byte, so the request's size in bytes is
// more tokens than it can hold.
function maxCost(params: Anthropic.MessageCreateParamsNonStreaming): number {
  const inputTokens = Buffer.byteLength(JSON.stringify(params));
  const cost = inputTokens * PRICES.cacheWrite + params.max_tokens * PRICES.output;
  return Math.ceil(cost * promptMultiplier(inputTokens));
}

function costOf(usage: Anthropic.Usage): number {
  const written = usage.cache_creation_input_tokens ?? 0;
  const read = usage.cache_read_input_tokens ?? 0;
  const cost =
    usage.input_tokens * PRICES.input +
    written * PRICES.cacheWrite +
    read * PRICES.cacheRead +
    usage.output_tokens * PRICES.output;
  return Math.ceil(cost * promptMultiplier(usage.input_tokens + written + read));
}

// What the ledger keeps of a call that ran.
function usageOf({ id, usage }: Anthropic.Message, multiplier = 1): Usage {
  return {
    actualCostMicroUsd: Math.ceil(costOf(usage) * multiplier),
    inputTokens: usage.input_tokens + (usage.cache_creation_input_tokens ?? 0),
    cachedInputTokens: usage.cache_read_input_tokens ?? 0,
    outputTokens: usage.output_tokens,
    anthropicId: id,
  };
}

// The ledger -----------------------------------------------------------------

interface Reservation {
  ok: true;
  id: string;
  maxCostMicroUsd: number;
  // The demo address count this call added, taken back if it never ran.
  ipCountId: string | null;
  // It holds a turn, so it stays reserved until the turn ends.
  inTurn: boolean;
}

// Checks every limit and, when the call fits under all of them, records its maximum cost. A
// transaction-scoped lock makes concurrent checks take turns, so parallel calls can't overspend;
// it's held only for these queries, never during the call.
async function reserve(
  db: Database,
  q: AiQuestion<unknown>,
  maxCostMicroUsd: number,
  now: Date,
  { stillNeeded, isBatch = false }: { stillNeeded?: (tx: Tx) => Promise<boolean>; isBatch?: boolean } = {},
): Promise<Reservation | { ok: false; refusal: ScoreRefusal }> {
  const { userId, kind } = q.viewer;
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext('ai_spending'))`);
    const refuse = (refusal: ScoreRefusal) => ({ ok: false as const, refusal });
    const over = async (limit: number, scope?: SQL) =>
      (await spentThisMonth(tx, now, scope)) + maxCostMicroUsd > limit;

    if (stillNeeded) {
      // In this order: a turn saves its answer before it ends, so one that ended before the first
      // check shows in the second.
      if (await turnRunning(tx, q, now)) return refuse("in_progress");
      if (!(await stillNeeded(tx))) return refuse("in_progress");
    }
    const liveMatch = q.purpose === "demo_live_match";
    if (liveMatch) {
      if ((await countLiveMatches(tx, userId)) >= LIVE_MATCHES_PER_DEMO) return refuse("demo_used_up");
      if ((await countAddressToday(tx, q.ipHash!, now)) >= LIVE_MATCHES_PER_ADDRESS_PER_DAY) {
        return refuse("demo_address_limit");
      }
    }
    if (kind === "demo") {
      if (await over(AI_LIMITS_MICRO_USD.allDemos, eq(aiUsage.accountKind, "demo"))) return refuse("paused");
    } else if (await over(await monthlyLimit(tx, userId), eq(aiUsage.userId, userId))) {
      return refuse("capped");
    }
    if (await over(AI_LIMITS_MICRO_USD.wholeApp)) return refuse("paused");
    if (q.isRightAway && (await countRightAwayToday(tx, userId, now)) >= RIGHT_AWAY_PER_DAY) {
      return refuse("capped");
    }

    const [row] = await tx
      .insert(aiUsage)
      .values({
        at: now,
        userId,
        accountKind: kind,
        purpose: q.purpose,
        jobListingId: q.jobListingId,
        model: MODEL,
        isBatch,
        isRightAway: q.isRightAway ?? false,
        reservedCostMicroUsd: maxCostMicroUsd,
        status: "reserved",
      })
      .returning({ id: aiUsage.id });
    let ipCountId: string | null = null;
    if (liveMatch) {
      const [added] = await tx
        .insert(demoIpCounts)
        .values({ ipHash: q.ipHash!, use: "live_match", at: now })
        .returning({ id: demoIpCounts.id });
      ipCountId = added!.id;
    }
    return { ok: true, id: row!.id, maxCostMicroUsd, ipCountId, inTurn: !!stillNeeded };
  });
}

async function turnRunning(tx: Tx, q: AiQuestion<unknown>, now: Date): Promise<boolean> {
  const [row] = await tx
    .select({ id: aiUsage.id })
    .from(aiUsage)
    .where(
      and(
        eq(aiUsage.userId, q.viewer.userId),
        q.jobListingId ? eq(aiUsage.jobListingId, q.jobListingId) : isNull(aiUsage.jobListingId),
        eq(aiUsage.purpose, q.purpose),
        eq(aiUsage.status, "reserved"),
        // One waiting in a batch is hours away.
        eq(aiUsage.isBatch, false),
        gt(aiUsage.at, new Date(now.getTime() - TURN_MS)),
      ),
    )
    .limit(1);
  return !!row;
}

// Nothing more will be done with the call's answer. One that was released stays so.
async function endTurn(db: Database, reservation: Reservation) {
  await db
    .update(aiUsage)
    .set({ status: "settled" })
    .where(and(eq(aiUsage.id, reservation.id), eq(aiUsage.status, "reserved")));
}

type Usage = Pick<
  typeof aiUsage.$inferInsert,
  "actualCostMicroUsd" | "inputTokens" | "cachedInputTokens" | "outputTokens" | "anthropicId"
>;

// The call ran: what it cost replaces what was reserved.
async function settle(db: Database, reservation: Pick<Reservation, "id" | "inTurn">, actual: Usage) {
  await db
    .update(aiUsage)
    .set({ ...(reservation.inTurn ? {} : { status: "settled" as const }), ...actual })
    .where(eq(aiUsage.id, reservation.id));
}

// The call never ran: it costs nothing and counts against no limit.
async function release(db: Database, reservation: Reservation) {
  await db.transaction(async (tx) => {
    await tx.update(aiUsage).set({ status: "released" }).where(eq(aiUsage.id, reservation.id));
    if (reservation.ipCountId) {
      await tx.delete(demoIpCounts).where(eq(demoIpCounts.id, reservation.ipCountId));
    }
  });
}

// Limits ---------------------------------------------------------------------

// Months are calendar months in UTC.
const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
const nextMonthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));

// This month's spending, counting calls still running at their maximum cost.
async function spentThisMonth(db: Database | Tx, now: Date, scope?: SQL): Promise<number> {
  const cost = sql`coalesce(${aiUsage.actualCostMicroUsd}, ${aiUsage.reservedCostMicroUsd})`;
  const [row] = await db
    .select({ spent: sql<number>`coalesce(sum(${cost}), 0)`.mapWith(Number) })
    .from(aiUsage)
    .where(and(gte(aiUsage.at, monthStart(now)), ne(aiUsage.status, "released"), scope));
  return row!.spent;
}

async function monthlyLimit(db: Database | Tx, userId: string): Promise<number> {
  const [user] = await db
    .select({ limit: users.monthlyAiLimitMicroUsd })
    .from(users)
    .where(eq(users.id, userId));
  return user?.limit ?? 0;
}

async function countLiveMatches(db: Database | Tx, userId: string): Promise<number> {
  const [row] = await db
    .select({ n: count() })
    .from(aiUsage)
    .where(
      and(eq(aiUsage.userId, userId), eq(aiUsage.purpose, "demo_live_match"), ne(aiUsage.status, "released")),
    );
  return row!.n;
}

async function countAddressToday(db: Database | Tx, ipHash: string, now: Date): Promise<number> {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const [row] = await db
    .select({ n: count() })
    .from(demoIpCounts)
    .where(
      and(eq(demoIpCounts.ipHash, ipHash), eq(demoIpCounts.use, "live_match"), gt(demoIpCounts.at, dayAgo)),
    );
  return row!.n;
}

// Counted as they're reserved, so ones running at once can't pass the limit.
async function countRightAwayToday(tx: Database | Tx, userId: string, now: Date): Promise<number> {
  const dayAgo = new Date(now.getTime() - DAY_MS);
  const isCounted = and(eq(aiUsage.isRightAway, true), ne(aiUsage.status, "released"));
  return tx.$count(aiUsage, and(eq(aiUsage.userId, userId), isCounted, gt(aiUsage.at, dayAgo)));
}

// Live Matches this Demo Account can still run. Reserved and settled calls count;
// released ones never ran.
export async function liveMatchesLeft(db: Database, userId: string): Promise<number> {
  return Math.max(0, LIVE_MATCHES_PER_DEMO - (await countLiveMatches(db, userId)));
}

// A User's AI usage this month against their limit, for Settings.
export async function aiUsageThisMonth(db: Database, userId: string, now: Date) {
  return {
    usedMicroUsd: await spentThisMonth(db, now, eq(aiUsage.userId, userId)),
    limitMicroUsd: await monthlyLimit(db, userId),
    resetsAt: nextMonthStart(now),
  };
}
