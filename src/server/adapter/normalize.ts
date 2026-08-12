/**
 * Normalize Pi AgentMessage objects into the browser-safe ChatMessage shape.
 *
 * Tool-result messages are folded into the assistant message's `toolCalls`
 * array (the UI renders tool activity attached to the assistant turn), so
 * `normalizeMessage` returns null for role "toolResult" messages.
 */
import type { AgentMessage } from "@earendil-works/pi-agent-core";
import type { ChatMessage, ToolCallView } from "../../shared/protocol.js";

const MAX_PREVIEW = 4000;
const MAX_ARGS = 300;

export function truncatePreview(text: string, max = MAX_PREVIEW): string {
  if (text.length <= max) return text;
  return text.slice(0, max) + "\n… [truncated]";
}

export function summarizeArgs(args: unknown): string {
  if (args === undefined || args === null) return "";
  if (typeof args === "string") return args.length > MAX_ARGS ? args.slice(0, MAX_ARGS) + "…" : args;
  if (typeof args !== "object") return String(args);
  try {
    const s = JSON.stringify(args);
    return s.length > MAX_ARGS ? s.slice(0, MAX_ARGS) + "…" : s;
  } catch {
    return "[unserializable]";
  }
}

function textOf(msg: AgentMessage): string {
  if (msg.role === "user") {
    if (typeof msg.content === "string") return msg.content;
    return msg.content
      .filter((c) => c.type === "text")
      .map((c) => (c as { text: string }).text)
      .join("");
  }
  if (msg.role === "assistant") {
    return msg.content
      .filter((c) => c.type === "text")
      .map((c) => (c as { text: string }).text)
      .join("");
  }
  return "";
}

function thinkingOf(msg: AgentMessage): string {
  if (msg.role !== "assistant") return "";
  return msg.content
    .filter((c) => c.type === "thinking")
    .map((c) => (c as { thinking: string }).thinking)
    .join("");
}

function toolCallsOf(msg: AgentMessage): ToolCallView[] {
  if (msg.role !== "assistant") return [];
  return msg.content
    .filter((c) => c.type === "toolCall")
    .map((c) => {
      const tc = c as { id: string; name: string; arguments: Record<string, any> };
      return {
        id: tc.id,
        name: tc.name,
        argsSummary: summarizeArgs(tc.arguments),
        status: "success" as const,
        preview: "",
        isError: false,
      };
    });
}

export function normalizeMessage(msg: AgentMessage): ChatMessage | null {
  if (msg.role === "toolResult") return null;

  if (msg.role === "user") {
    return {
      id: stableId(msg),
      role: "user",
      text: textOf(msg),
      timestamp: msg.timestamp ?? Date.now(),
    };
  }

  // assistant
  const a = msg as unknown as { stopReason?: string; errorMessage?: string };
  const isError = a.stopReason === "error" || a.stopReason === "aborted";
  return {
    id: stableId(msg),
    role: "assistant",
    text: textOf(msg),
    thinking: thinkingOf(msg),
    toolCalls: toolCallsOf(msg),
    status: isError ? "error" : "done",
    error: a.errorMessage,
    timestamp: msg.timestamp ?? Date.now(),
  };
}

/**
 * Stable id for a message. Prefer the SDK's own message id when present;
 * otherwise derive a stable id from role + timestamp + content hash.
 */
export function stableId(msg: AgentMessage): string {
  const anyMsg = msg as unknown as { id?: string };
  if (anyMsg.id) return anyMsg.id;
  const base = `${msg.role}:${msg.timestamp ?? 0}:${textOf(msg).slice(0, 40)}`;
  let h = 0;
  for (let i = 0; i < base.length; i++) h = (h * 31 + base.charCodeAt(i)) | 0;
  return `${msg.role}_${Math.abs(h).toString(36)}`;
}
