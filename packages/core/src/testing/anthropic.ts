import Anthropic from "@anthropic-ai/sdk";
import type { AnthropicClient, AnthropicClients, BatchRequest, BatchResult } from "../ai-gateway.ts";

// What the fake Anthropic does with one call: gives an answer (sent as JSON), stops for some other
// reason, fails with an HTTP status, or never replies.
export type ScriptedReply =
  | { answer: unknown; usage?: Partial<Anthropic.Usage> }
  | { stopReason: Anthropic.StopReason }
  | { status: number; message?: string; errorCode?: string }
  | { noReply: true };

// What became of one request in a batch.
export type BatchReply = Exclude<ScriptedReply, { noReply: true }> | { expired: true };

export interface FakeBatch {
  account: "real" | "demo";
  requests: BatchRequest[];
  // Ends the batch, with a reply to each request: what was asked, and the request's place in the batch.
  end(reply: (asked: string, index: number) => BatchReply): void;
  // From now on, asking how the batch is going fails.
  stopAnswering(): void;
}

export interface FakeAnthropic {
  clients: AnthropicClients;
  // Every call made, in order.
  calls: { account: "real" | "demo"; params: Anthropic.MessageCreateParamsNonStreaming }[];
  // The replies to come, one per call. A call with none left fails the test.
  script(...replies: (ScriptedReply | Promise<ScriptedReply>)[]): void;
  // Every batch sent, in order. Each is in progress until it's ended.
  batches: FakeBatch[];
  // Refuses the next batch with this HTTP status.
  refuseBatch(status: number): void;
}

export function createFakeAnthropic(): FakeAnthropic {
  const calls: FakeAnthropic["calls"] = [];
  const replies: (ScriptedReply | Promise<ScriptedReply>)[] = [];
  const batches: FakeBatch[] = [];
  const results = new Map<string, BatchResult[]>();
  const refusals: number[] = [];
  const unanswered = new Set<string>();
  const client = (account: "real" | "demo"): AnthropicClient => ({
    createMessage: async (params) => {
      calls.push({ account, params });
      const next = replies.shift();
      if (!next) throw new Error("The fake Anthropic has no reply scripted for this call");
      return messageFrom(await next, params, `msg_${calls.length}`);
    },
    createBatch: async (requests) => {
      const status = refusals.shift();
      if (status) throw httpError({ status });
      const id = `msgbatch_${batches.length + 1}`;
      batches.push({
        account,
        requests,
        stopAnswering: () => void unanswered.add(id),
        end: (reply) =>
          results.set(
            id,
            requests.map(({ custom_id, params }, i) => {
              const given = reply(JSON.stringify(params.messages[0]!.content), i);
              if ("expired" in given) return { custom_id, result: { type: "expired" } };
              if ("status" in given) {
                const error = { type: "invalid_request_error", message: "scripted" };
                return {
                  custom_id,
                  result: { type: "errored", error: { type: "error", error } },
                } as BatchResult;
              }
              const message = messageFrom(given, params, `msg_${id}_${i}`);
              return { custom_id, result: { type: "succeeded", message } };
            }),
          ),
      });
      return { id };
    },
    batchEnded: async (id) => {
      if (unanswered.has(id)) throw httpError({ status: 500 });
      return results.has(id);
    },
    batchResults: async (id) =>
      (async function* () {
        yield* results.get(id)!;
      })(),
  });
  return {
    clients: { real: client("real"), demo: client("demo") },
    calls,
    script: (...more) => void replies.push(...more),
    batches,
    refuseBatch: (status) => void refusals.push(status),
  };
}

function httpError({ status, message = "scripted", errorCode }: Extract<ScriptedReply, { status: number }>) {
  const details = errorCode ? { error_code: errorCode } : undefined;
  const body = { type: "error", error: { type: "error", message, details } };
  return Anthropic.APIError.generate(status, body, undefined, new Headers());
}

function messageFrom(
  reply: ScriptedReply,
  params: Anthropic.MessageCreateParamsNonStreaming,
  id: string,
): Anthropic.Message {
  if ("noReply" in reply) throw new Anthropic.APIConnectionTimeoutError();
  if ("status" in reply) throw httpError(reply);
  const answered = "answer" in reply;
  return {
    id,
    type: "message",
    role: "assistant",
    model: params.model,
    content: answered ? [{ type: "text", text: JSON.stringify(reply.answer), citations: null }] : [],
    stop_reason: answered ? "end_turn" : reply.stopReason,
    stop_sequence: null,
    usage: { input_tokens: 3000, output_tokens: 1000, ...(answered ? reply.usage : {}) },
  } as Anthropic.Message;
}
