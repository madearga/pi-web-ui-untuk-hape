/**
 * Chat state reducer. Applies ChatEvents to a ChatState, reconciling by stable
 * item IDs so replayed events after a reconnect never produce duplicates.
 */
import type { ChatEvent, ChatMessage, ChatState } from "../shared/protocol";

export function applyEvent(state: ChatState, event: ChatEvent): ChatState {
  switch (event.type) {
    case "snapshot":
      return event.chat;
    case "message_start":
    case "message_update":
    case "message_end":
      return upsertMessage(state, event.message);
    case "tool_start":
    case "tool_update":
    case "tool_end":
      return upsertTool(state, event.tool);
    case "queue_update":
      return { ...state, queue: { steering: event.steering, followUp: event.followUp } };
    case "status_change":
      return { ...state, status: event.status };
    case "error":
      return { ...state, error: event.message };
    default:
      return state;
  }
}

function upsertMessage(state: ChatState, msg: ChatMessage): ChatState {
  const idx = state.messages.findIndex((m) => m.id === msg.id);
  const messages = [...state.messages];
  if (idx >= 0) messages[idx] = msg;
  else messages.push(msg);
  return { ...state, messages };
}

function upsertTool(state: ChatState, tool: { id: string; name: string; argsSummary: string; status: "running" | "success" | "error"; preview: string; isError: boolean }): ChatState {
  const messages = state.messages.map((m) => {
    if (m.role !== "assistant") return m;
    const idx = m.toolCalls.findIndex((t) => t.id === tool.id);
    if (idx < 0) return { ...m, toolCalls: [...m.toolCalls, tool] };
    const toolCalls = [...m.toolCalls];
    toolCalls[idx] = { ...toolCalls[idx], ...tool };
    return { ...m, toolCalls };
  });
  return { ...state, messages };
}
