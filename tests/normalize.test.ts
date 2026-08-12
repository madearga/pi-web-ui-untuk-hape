import { describe, expect, it } from "vitest";
import { normalizeMessage, summarizeArgs, truncatePreview } from "../src/server/adapter/normalize";
import type { AgentMessage } from "@earendil-works/pi-agent-core";

const userMsg: AgentMessage = {
  role: "user",
  content: "hello world",
  timestamp: 1000,
} as AgentMessage;

const assistantMsg: AgentMessage = {
  role: "assistant",
  content: [
    { type: "thinking", thinking: "let me think" },
    { type: "text", text: "the answer" },
    { type: "toolCall", id: "t1", name: "read", arguments: { path: "/tmp/x" } },
  ],
  api: "anthropic",
  provider: "anthropic",
  model: "claude",
  usage: { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, totalTokens: 2, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
  stopReason: "stop",
  timestamp: 2000,
} as unknown as AgentMessage;

const toolResultMsg: AgentMessage = {
  role: "toolResult",
  toolCallId: "t1",
  toolName: "read",
  content: [{ type: "text", text: "file contents" }],
  isError: false,
  timestamp: 3000,
} as unknown as AgentMessage;

describe("normalizeMessage", () => {
  it("normalizes a user message", () => {
    const n = normalizeMessage(userMsg);
    expect(n).not.toBeNull();
    if (n!.role !== "user") throw new Error("expected user");
    expect(n!.text).toBe("hello world");
  });

  it("normalizes an assistant message with thinking + tool calls", () => {
    const n = normalizeMessage(assistantMsg);
    expect(n).not.toBeNull();
    if (n!.role !== "assistant") throw new Error("expected assistant");
    expect(n!.text).toBe("the answer");
    expect(n!.thinking).toBe("let me think");
    expect(n!.toolCalls).toHaveLength(1);
    expect(n!.toolCalls[0].name).toBe("read");
    expect(n!.toolCalls[0].argsSummary).toContain("/tmp/x");
  });

  it("returns null for tool result messages", () => {
    expect(normalizeMessage(toolResultMsg)).toBeNull();
  });

  it("marks aborted/error messages as error", () => {
    const err = { ...assistantMsg, stopReason: "error", errorMessage: "boom" } as unknown as AgentMessage;
    const n = normalizeMessage(err);
    expect(n).not.toBeNull();
    if (n!.role !== "assistant") throw new Error("expected assistant");
    expect(n!.status).toBe("error");
    expect(n!.error).toBe("boom");
  });
});

describe("summarizeArgs / truncatePreview", () => {
  it("summarizes objects", () => {
    expect(summarizeArgs({ a: 1, b: "x" })).toContain("a");
  });
  it("truncates long previews", () => {
    const long = "x".repeat(5000);
    expect(truncatePreview(long)).toContain("[truncated]");
  });
});
