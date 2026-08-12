/**
 * Browser API client. Attaches the CSRF token to every mutation.
 */
import type {
  Bootstrap,
  ChatState,
  ModelInfo,
  SessionSummary,
  WorkspaceInfo,
} from "../shared/protocol";

let csrfToken = "";

export function setCsrfToken(token: string) {
  csrfToken = token;
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.headers as Record<string, string> | undefined),
  };
  if (init.method && init.method !== "GET" && init.method !== "HEAD") {
    headers["x-csrf-token"] = csrfToken;
    headers["Content-Type"] = "application/json";
  }
  const res = await fetch(path, { ...init, headers });
  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const body = await res.json();
      if (body && typeof body.message === "string") message = body.message;
    } catch {
      /* ignore */
    }
    throw new Error(message);
  }
  return res.json() as Promise<T>;
}

export const api = {
  bootstrap: () => request<Bootstrap>("/api/bootstrap"),
  openWorkspace: (path: string) =>
    request<WorkspaceInfo>("/api/workspaces/open", { method: "POST", body: JSON.stringify({ path }) }),
  setWorkspaceTrust: (id: string, trusted: boolean) =>
    request<{ ok: true }>(`/api/workspaces/${id}/trust`, { method: "POST", body: JSON.stringify({ trusted }) }),
  listSessions: (id: string) => request<{ sessions: SessionSummary[] }>(`/api/workspaces/${id}/sessions`),
  createChat: (workspaceId: string) =>
    request<ChatState>("/api/chats", { method: "POST", body: JSON.stringify({ workspaceId }) }),
  resumeChat: (workspaceId: string, sessionId: string) =>
    request<ChatState>("/api/chats/resume", { method: "POST", body: JSON.stringify({ workspaceId, sessionId }) }),
  getChat: (id: string) => request<ChatState>(`/api/chats/${id}`),
  sendMessage: (id: string, text: string, mode: "normal" | "steer" | "followUp" = "normal") =>
    request<{ ok: true; accepted: boolean }>(`/api/chats/${id}/messages`, {
      method: "POST",
      body: JSON.stringify({ text, mode }),
    }),
  abort: (id: string) => request<{ ok: true }>(`/api/chats/${id}/abort`, { method: "POST" }),
  patchConfig: (id: string, patch: { model?: { provider: string; id: string }; thinkingLevel?: string; tools?: "readonly" | "full" }) =>
    request<ChatState>(`/api/chats/${id}/config`, { method: "PATCH", body: JSON.stringify(patch) }),
  rename: (id: string, name: string) =>
    request<{ ok: true }>(`/api/chats/${id}/rename`, { method: "POST", body: JSON.stringify({ name }) }),
  compact: (id: string) => request<{ ok: true }>(`/api/chats/${id}/compact`, { method: "POST" }),
  extensionDialog: (id: string, requestId: string, value: string | boolean | null) =>
    request<{ ok: true }>(`/api/chats/${id}/extension-dialog`, {
      method: "POST",
      body: JSON.stringify({ requestId, value }),
    }),
  dispose: (id: string) => request<{ ok: true }>(`/api/chats/${id}`, { method: "DELETE" }),
};

export type { Bootstrap, ChatState, ModelInfo, SessionSummary, WorkspaceInfo };
