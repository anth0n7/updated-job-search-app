import Anthropic from "@anthropic-ai/sdk";
import type { AnthropicClient, AnthropicClients } from "../ai-gateway.ts";

// What the fake Anthropic does with one call: gives an answer (sent as JSON), stops for some other
// reason, fails with an HTTP status, or never replies.
export type ScriptedReply =
  | { answer: unknown; usage?: Partial<Anthropic.Usage> }
  | { stopReason: Anthropic.StopReason }
  | { status: number; message?: string; errorCode?: string }
  | { noReply: true };

export interface FakeAnthropic {
  clients: AnthropicClients;
  // Every call made, in order.
  calls: { account: "real" | "demo"; params: Anthropic.MessageCreateParamsNonStreaming }[];
  // The replies to come, one per call. A call with none left fails the test.
  script(...replies: (ScriptedReply | Promise<ScriptedReply>)[]): void;
}

export function createFakeAnthropic(): FakeAnthropic {
  const calls: FakeAnthropic["calls"] = [];
  const replies: (ScriptedReply | Promise<ScriptedReply>)[] = [];
  const client = (account: "real" | "demo"): AnthropicClient => ({
    createMessage: async (params) => {
      calls.push({ account, params });
      const next = replies.shift();
      if (!next) throw new Error("The fake Anthropic has no reply scripted for this call");
      const reply = await next;
      if ("noReply" in reply) throw new Anthropic.APIConnectionTimeoutError();
      if ("status" in reply) {
        const details = reply.errorCode ? { error_code: reply.errorCode } : undefined;
        const body = {
          type: "error",
          error: { type: "error", message: reply.message ?? "scripted", details },
        };
        throw Anthropic.APIError.generate(reply.status, body, undefined, new Headers());
      }
      const answered = "answer" in reply;
      return {
        id: `msg_${calls.length}`,
        type: "message",
        role: "assistant",
        model: params.model,
        content: answered ? [{ type: "text", text: JSON.stringify(reply.answer), citations: null }] : [],
        stop_reason: answered ? "end_turn" : reply.stopReason,
        stop_sequence: null,
        usage: { input_tokens: 3000, output_tokens: 1000, ...(answered ? reply.usage : {}) },
      } as Anthropic.Message;
    },
  });
  return {
    clients: { real: client("real"), demo: client("demo") },
    calls,
    script: (...more) => void replies.push(...more),
  };
}
