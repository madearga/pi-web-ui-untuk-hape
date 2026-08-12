/**
 * Deterministic fake Pi adapter.
 *
 * Used by unit + API + e2e tests so default tests NEVER send a paid model
 * request. It simulates the full lifecycle: open workspace -> create chat ->
 * send -> SSE stream -> settle -> reconnect -> resume. All responses are
 * canned and deterministic; streaming is driven by a configurable delay.
 */
import type {
  Bootstrap,
  ChatEvent,
  ChatMessage,
  ChatState,
  ModelInfo,
  SessionSummary,
  WorkspaceInfo,
} from "../../shared/protocol.js";
import type { ChatHandle, PiAdapter, SendMode, SendResult } from "./types.js";

interface FakeWorkspace {
  id: string;
  path: string;
  name: string;
  sessions: SessionSummary[];
  /** per-session transcript for resume */
  transcripts: Map<string, ChatMessage[]>;
}

interface FakeChat {
  state: ChatState;
  listeners: Set<(event: ChatEvent) => void>;
  generation: number;
  disposed: boolean;
  timers: ReturnType<typeof setTimeout>[];
}

let seq = 0;
const nextId = (p: string) => `${p}_${(++seq).toString(36)}`;

const FAKE_MODELS: ModelInfo[] = [
  {
    provider: "fake",
    id: "fake-model",
    label: "Fake Model (test)",
    supportsThinking: true,
    thinkingLevels: ["off", "low", "medium", "high"],
  },
];

const FAKE_RESPONSE =
  "This is a deterministic fake response from the test adapter.\n\n" +
  "It simulates a real Pi run so the UI and API can be verified without " +
  "spending any model tokens.";

export interface FakeAdapterOptions {
  /** Delay between streamed events in ms. 0 = emit as fast as possible. */
  delayMs?: number;
  /** Initial recent workspace hints. */
  recentWorkspaces?: string[];
}

export class FakeAdapter implements PiAdapter {
  private workspaces = new Map<string, FakeWorkspace>();
  private chats = new Map<string, FakeChat>();
  private delayMs: number;
  private recentWorkspaces: string[];

  constructor(opts: FakeAdapterOptions = {}) {
    this.delayMs = opts.delayMs ?? 5;
    this.recentWorkspaces = opts.recentWorkspaces ?? [];
  }

  private emit(chat: FakeChat, event: ChatEvent) {
    for (const l of chat.listeners) l(event);
  }

  private schedule(chat: FakeChat, fn: () => void) {
    const t = setTimeout(() => {
      if (chat.disposed) return;
      fn();
    }, this.delayMs);
    chat.timers.push(t);
  }

  private getChatOrThrow(chatId: string): FakeChat {
    const chat = this.chats.get(chatId);
    if (!chat) throw new Error(`chat not found: ${chatId}`);
    return chat;
  }

  private getWorkspace(workspaceId: string): FakeWorkspace {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error(`workspace not found: ${workspaceId}`);
    return ws;
  }

  private setStatus(chat: FakeChat, status: ChatState["status"]) {
    chat.state.status = status;
    this.emit(chat, { type: "status_change", status });
  }
  private persist(chat: FakeChat) {
    const ws = this.workspaces.get(chat.state.workspaceId);
    if (ws) ws.transcripts.set(chat.state.sessionId, chat.state.messages);
  }

  async getBootstrap(): Promise<Bootstrap> {
    return {
      app: {
        version: "0.1.0",
        host: "127.0.0.1",
        port: 4783,
        workspaceRoots: [],
      },
      pi: {
        version: "0.84.1",
        agentDir: "/fake/agent",
        sessionDir: "/fake/agent/sessions",
        authenticatedModels: FAKE_MODELS,
        hasAuth: true,
      },
      csrfToken: "fake-csrf-token",
      recentWorkspaces: this.recentWorkspaces,
    };
  }

  async listModels(): Promise<ModelInfo[]> {
    return FAKE_MODELS;
  }

  async openWorkspace(path: string): Promise<WorkspaceInfo> {
    const id = nextId("ws");
    const name = path.split("/").filter(Boolean).pop() || path;
    const ws: FakeWorkspace = { id, path, name, sessions: [], transcripts: new Map() };
    this.workspaces.set(id, ws);
    if (!this.recentWorkspaces.includes(path)) this.recentWorkspaces.unshift(path);
    return {
      id,
      path,
      name,
      trust: { trusted: true, hasTrustResources: false, options: [] },
      models: FAKE_MODELS,
      sessions: ws.sessions,
    };
  }

  async listSessions(workspaceId: string): Promise<SessionSummary[]> {
    return this.getWorkspace(workspaceId).sessions;
  }

  private makeChat(ws: FakeWorkspace, session: SessionSummary, history: ChatMessage[]): ChatHandle {
    const chatId = nextId("chat");
    const state: ChatState = {
      id: chatId,
      workspaceId: ws.id,
      sessionId: session.id,
      sessionFile: session.path,
      cwd: ws.path,
      name: session.name ?? "New chat",
      model: "fake/fake-model",
      thinkingLevel: "medium",
      tools: "readonly",
      activeToolNames: ["read", "grep", "find", "ls"],
      status: "idle",
      generation: 0,
      messages: history,
      queue: { steering: [], followUp: [] },
    };
    const chat: FakeChat = { state, listeners: new Set(), generation: 0, disposed: false, timers: [] };
    this.chats.set(chatId, chat);
    return { chatId, state };
  }

  async createChat(workspaceId: string): Promise<ChatHandle> {
    const ws = this.getWorkspace(workspaceId);
    const now = Date.now();
    const session: SessionSummary = {
      id: nextId("sess"),
      path: `/fake/sessions/${nextId("file")}.jsonl`,
      name: "New chat",
      cwd: ws.path,
      messageCount: 0,
      firstMessage: "",
      created: now,
      modified: now,
    };
    ws.sessions.unshift(session);
    ws.transcripts.set(session.id, []);
    return this.makeChat(ws, session, []);
  }

  async resumeChat(workspaceId: string, sessionId: string): Promise<ChatHandle> {
    const ws = this.getWorkspace(workspaceId);
    const session = ws.sessions.find((s) => s.id === sessionId);
    if (!session) throw new Error(`session not found: ${sessionId}`);
    const history = ws.transcripts.get(sessionId) ?? [];
    return this.makeChat(ws, session, history);
  }

  async getChat(chatId: string): Promise<ChatState> {
    return this.getChatOrThrow(chatId).state;
  }

  async sendMessage(chatId: string, text: string, mode: SendMode): Promise<SendResult> {
    const chat = this.getChatOrThrow(chatId);
    const st = chat.state;
    if (st.status !== "idle") {
      // Simulate queueing while busy.
      if (mode === "steer") st.queue.steering.push(text);
      else st.queue.followUp.push(text);
      this.emit(chat, { type: "queue_update", steering: st.queue.steering, followUp: st.queue.followUp });
      return { accepted: true };
    }

    const userMsg: ChatMessage = {
      id: nextId("msg"),
      role: "user",
      text,
      timestamp: Date.now(),
    };
    st.messages.push(userMsg);
    st.generation += 1;
    this.emit(chat, { type: "message_start", message: userMsg });
    this.setStatus(chat, "streaming");
    this.emit(chat, { type: "agent_start" });

    this.persist(chat);
    const assistantId = nextId("msg");
    const toolId = nextId("tool");
    const assistant: ChatMessage = {
      id: assistantId,
      role: "assistant",
      text: "",
      thinking: "",
      toolCalls: [],
      status: "streaming",
      timestamp: Date.now(),
    };
    st.messages.push(assistant);
    this.emit(chat, { type: "message_start", message: assistant });

    // thinking deltas
    const thinking = "Thinking about the request deterministically...";
    for (let i = 0; i < thinking.length; i += 8) {
      const chunk = thinking.slice(i, i + 8);
      this.schedule(chat, () => {
        assistant.thinking += chunk;
        this.emit(chat, { type: "message_update", message: { ...assistant } });
      });
    }

    // tool execution
    this.schedule(chat, () => {
      const toolView = { id: toolId, name: "read", argsSummary: `{ path: "${st.cwd}/README.md" }`, status: "running" as const, preview: "", isError: false };
      assistant.toolCalls.push(toolView);
      this.emit(chat, { type: "tool_start", tool: toolView });
    });

    this.schedule(chat, () => {
      const toolView = { id: toolId, name: "read", argsSummary: `{ path: "${st.cwd}/README.md" }`, status: "success" as const, preview: "# Fake README\nDeterministic content.", isError: false };
      const tc = assistant.toolCalls.find((t) => t.id === toolId);
      if (tc) Object.assign(tc, toolView);
      this.emit(chat, { type: "tool_end", tool: toolView });
    });

    // text deltas
    for (let i = 0; i < FAKE_RESPONSE.length; i += 12) {
      const chunk = FAKE_RESPONSE.slice(i, i + 12);
      this.schedule(chat, () => {
        assistant.text += chunk;
        this.emit(chat, { type: "message_update", message: { ...assistant } });
      });
    }

    // settle
    this.schedule(chat, () => {
      assistant.status = "done";
      this.emit(chat, { type: "message_end", message: { ...assistant } });
      this.emit(chat, { type: "agent_settled" });
      this.setStatus(chat, "idle");
      this.persist(chat);
    });

    return { accepted: true };
  }

  async abort(chatId: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    chat.state.queue = { steering: [], followUp: [] };
    this.emit(chat, { type: "queue_update", steering: [], followUp: [] });
    this.setStatus(chat, "idle");
  }

  async setModel(chatId: string, provider: string, modelId: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    chat.state.model = `${provider}/${modelId}`;
  }

  async setThinkingLevel(chatId: string, level: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    chat.state.thinkingLevel = level;
  }

  async setTools(chatId: string, mode: "readonly" | "full"): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    chat.state.tools = mode;
    chat.state.activeToolNames = mode === "readonly" ? ["read", "grep", "find", "ls"] : ["read", "bash", "edit", "write", "grep", "find", "ls"];
  }

  async rename(chatId: string, name: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    chat.state.name = name;
    const ws = this.getWorkspace(chat.state.workspaceId);
    const session = ws.sessions.find((s) => s.id === chat.state.sessionId);
    if (session) session.name = name;
  }

  async compact(chatId: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    this.emit(chat, { type: "compaction_start" });
    this.setStatus(chat, "compacting");
    this.schedule(chat, () => {
      this.emit(chat, { type: "compaction_end" });
      this.setStatus(chat, "idle");
    });
  }

  async extensionDialogResponse(chatId: string, requestId: string, value: string | boolean | null): Promise<void> {
    // Fake: no-op, just acknowledge.
    void chatId;
    void requestId;
    void value;
  }

  async dispose(chatId: string): Promise<void> {
    const chat = this.chats.get(chatId);
    if (!chat) return;
    chat.disposed = true;
    for (const t of chat.timers) clearTimeout(t);
    chat.listeners.clear();
    this.chats.delete(chatId);
  }

  subscribe(chatId: string, listener: (event: ChatEvent) => void): () => void {
    const chat = this.getChatOrThrow(chatId);
    chat.listeners.add(listener);
    return () => chat.listeners.delete(listener);
  }
}
