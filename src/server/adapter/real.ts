/**
 * Real Pi adapter backed by @earendil-works/pi-coding-agent (0.84.1).
 *
 * One live AgentSession per web chat. Maintains chatId -> session and
 * sessionFile -> chatId so a native session file is never opened by two live
 * AgentSession instances in this process. Normalizes SDK events into the
 * browser-safe ChatEvent stream.
 */
import os from "node:os";
import path from "node:path";
import {
  createAgentSession,
  DefaultResourceLoader,
  getAgentDir,
  hasTrustRequiringProjectResources,
  ModelRuntime,
  ProjectTrustStore,
  SessionManager,
  SettingsManager,
  VERSION,
  initTheme,
  type AgentSession,
  type AgentSessionEvent,
  type ExtensionUIContext,
  type Theme,
} from "@earendil-works/pi-coding-agent";
import type {
  Bootstrap,
  ChatEvent,
  ChatMessage,
  ChatState,
  ModelInfo,
  SessionSummary,
  WorkspaceInfo,
} from "../../shared/protocol.js";
import { normalizeMessage, summarizeArgs, truncatePreview } from "./normalize.js";
import type { ChatHandle, PiAdapter, SendMode, SendResult } from "./types.js";

const READONLY_TOOLS = ["read", "grep", "find", "ls"];

const THEME_KEY = Symbol.for("@earendil-works/pi-coding-agent:theme");

/** Read the initialized global theme (set by initTheme()), or fall back to an
 *  empty object so a mis-configured extension never crashes the whole server. */
function globalTheme(): Theme {
  return (globalThis as Record<symbol, unknown>)[THEME_KEY] as Theme;
}

let seq = 0;
const nextId = (p: string) => `${p}_${(++seq).toString(36)}`;

interface PendingDialog {
  resolve: (value: string | boolean | undefined) => void;
}

interface LiveChat {
  chatId: string;
  workspaceId: string;
  session: AgentSession;
  state: ChatState;
  listeners: Set<(event: ChatEvent) => void>;
  pendingDialogs: Map<string, PendingDialog>;
  pendingAssistantId: string | null;
  flushTimer: ReturnType<typeof setTimeout> | null;
  disposed: boolean;
}

interface Workspace {
  id: string;
  path: string;
  name: string;
  loader: DefaultResourceLoader;
  settingsManager: SettingsManager;
}

export interface RealAdapterOptions {
  agentDir?: string;
  workspaceRoots?: string[];
  recentWorkspaces?: string[];
}

export class RealAdapter implements PiAdapter {
  private agentDir: string;
  private modelRuntime: ModelRuntime;
  private workspaces = new Map<string, Workspace>();
  private chats = new Map<string, LiveChat>();
  private fileToChat = new Map<string, string>();
  private workspaceRoots: string[];
  private recentWorkspaces: string[];

  private constructor(modelRuntime: ModelRuntime, opts: RealAdapterOptions) {
    this.modelRuntime = modelRuntime;
    this.agentDir = opts.agentDir ?? getAgentDir();
    this.workspaceRoots = opts.workspaceRoots ?? [];
    this.recentWorkspaces = opts.recentWorkspaces ?? [];
  }

  static async create(opts: RealAdapterOptions = {}): Promise<RealAdapter> {
    // Initialize the global theme so extensions that reach for `ctx.ui.theme`
    // (e.g. status-line renderers) get a real Theme instance instead of undefined.
    initTheme();
    const modelRuntime = await ModelRuntime.create({ refreshOnCreate: false });
    return new RealAdapter(modelRuntime, opts);
  }

  /* ---------------------------------------------------------------- */
  /* Bootstrap                                                         */
  /* ---------------------------------------------------------------- */

  async getBootstrap(): Promise<Bootstrap> {
    const models = await this.listModels();
    return {
      app: {
        version: "0.1.0",
        host: "127.0.0.1",
        port: 4783,
        workspaceRoots: this.workspaceRoots,
      },
      pi: {
        version: VERSION,
        agentDir: this.agentDir,
        sessionDir: SessionManager.create(os.homedir()).getSessionDir(),
        authenticatedModels: models,
        hasAuth: models.length > 0,
      },
      csrfToken: "",
      recentWorkspaces: this.recentWorkspaces,
    };
  }

  async listModels(): Promise<ModelInfo[]> {
    // Prefer the cached snapshot (no network); only refresh when empty.
    let available = this.modelRuntime.getAvailableSnapshot();
    if (available.length === 0) {
      try {
        available = await this.modelRuntime.getAvailable();
      } catch {
        available = this.modelRuntime.getAvailableSnapshot();
      }
    }
    // Defensive: drop models with missing id/name so the wire schema never fails.
    return available
      .filter((m) => m && typeof m.id === "string" && typeof m.name === "string")
      .map((m) => ({
        provider: m.provider,
        id: m.id,
        label: m.name,
        supportsThinking: !!m.reasoning,
        thinkingLevels: m.thinkingLevelMap ? Object.keys(m.thinkingLevelMap) : [],
      }));
  }

  /* ---------------------------------------------------------------- */
  /* Workspaces                                                        */
  /* ---------------------------------------------------------------- */

  private async getOrCreateWorkspace(realPath: string): Promise<Workspace> {
    for (const ws of this.workspaces.values()) {
      if (ws.path === realPath) return ws;
    }
    const id = nextId("ws");
    const name = path.basename(realPath) || realPath;
    const settingsManager = SettingsManager.create(realPath, this.agentDir);
    const loader = new DefaultResourceLoader({ cwd: realPath, agentDir: this.agentDir, settingsManager });
    const ws: Workspace = { id, path: realPath, name, loader, settingsManager };
    this.workspaces.set(id, ws);
    if (!this.recentWorkspaces.includes(realPath)) this.recentWorkspaces.unshift(realPath);
    return ws;
  }

  private trustDecision(realPath: string): boolean | null {
    const store = new ProjectTrustStore(this.agentDir);
    return store.get(realPath);
  }

  async openWorkspace(pathInput: string): Promise<WorkspaceInfo> {
    const realPath = path.resolve(pathInput);
    const ws = await this.getOrCreateWorkspace(realPath);
    const hasTrustResources = hasTrustRequiringProjectResources(realPath);
    const decision = this.trustDecision(realPath);
    const models = await this.listModels();
    const sessions = await this.listSessions(ws.id);
    return {
      id: ws.id,
      path: realPath,
      name: ws.name,
      trust: {
        trusted: decision === true,
        hasTrustResources,
        options: [],
      },
      models,
      sessions,
    };
  }

  async setWorkspaceTrust(workspaceId: string, trusted: boolean): Promise<void> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error("workspace not found");
    const store = new ProjectTrustStore(this.agentDir);
    store.set(ws.path, trusted);
    ws.settingsManager.setProjectTrusted(trusted);
    await ws.loader.reload({ resolveProjectTrust: async () => trusted });
  }

  async listSessions(workspaceId: string): Promise<SessionSummary[]> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error("workspace not found");
    const infos = await SessionManager.list(ws.path);
    return infos.map((info) => ({
      id: info.id,
      path: info.path,
      name: info.name,
      cwd: info.cwd,
      messageCount: info.messageCount,
      firstMessage: info.firstMessage,
      created: info.created.getTime(),
      modified: info.modified.getTime(),
    }));
  }

  /* ---------------------------------------------------------------- */
  /* Chat lifecycle                                                    */
  /* ---------------------------------------------------------------- */

  private async buildSession(ws: Workspace, sessionManager: SessionManager): Promise<AgentSession> {
    const decision = this.trustDecision(ws.path);
    if (hasTrustRequiringProjectResources(ws.path) && decision !== true) {
      throw new Error("Project trust not approved for this workspace. Approve trust before creating a chat.");
    }
    ws.settingsManager.setProjectTrusted(decision === true);
    await ws.loader.reload({ resolveProjectTrust: async () => decision === true });
    const { session } = await createAgentSession({
      cwd: ws.path,
      agentDir: this.agentDir,
      modelRuntime: this.modelRuntime,
      resourceLoader: ws.loader,
      sessionManager,
      settingsManager: ws.settingsManager,
      tools: READONLY_TOOLS,
    });
    return session;
  }

  private makeLiveChat(ws: Workspace, session: AgentSession): LiveChat {
    const chatId = nextId("chat");
    const messages: ChatMessage[] = [];
    for (const m of session.state.messages) {
      const n = normalizeMessage(m);
      if (n) messages.push(n);
    }
    const state: ChatState = {
      id: chatId,
      workspaceId: ws.id,
      sessionId: session.sessionId,
      sessionFile: session.sessionFile,
      cwd: ws.path,
      name: session.sessionName ?? "New chat",
      model: session.model ? `${session.model.provider}/${session.model.id}` : undefined,
      thinkingLevel: session.thinkingLevel,
      tools: "readonly",
      activeToolNames: session.getActiveToolNames(),
      status: "idle",
      generation: 0,
      messages,
      queue: { steering: [], followUp: [] },
    };
    const chat: LiveChat = {
      chatId,
      workspaceId: ws.id,
      session,
      state,
      listeners: new Set(),
      pendingDialogs: new Map(),
      pendingAssistantId: null,
      flushTimer: null,
      disposed: false,
    };
    this.chats.set(chatId, chat);
    if (session.sessionFile) this.fileToChat.set(session.sessionFile, chatId);
    this.bindSession(chat);
    return chat;
  }

  private bindSession(chat: LiveChat) {
    const session = chat.session;
    session.subscribe((event) => this.handleEvent(chat, event));
    session.bindExtensions({
      uiContext: this.makeUIContext(chat),
      onError: (err) => {
        this.emit(chat, { type: "error", message: err?.error ?? "extension error" });
      },
    });
  }

  async createChat(workspaceId: string): Promise<ChatHandle> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error("workspace not found");
    const session = await this.buildSession(ws, SessionManager.create(ws.path));
    const chat = this.makeLiveChat(ws, session);
    return { chatId: chat.chatId, state: chat.state };
  }

  async resumeChat(workspaceId: string, sessionId: string): Promise<ChatHandle> {
    const ws = this.workspaces.get(workspaceId);
    if (!ws) throw new Error("workspace not found");
    const infos = await SessionManager.list(ws.path);
    const info = infos.find((i) => i.id === sessionId);
    if (!info) throw new Error("session not found");
    // Attach to an existing live chat on the same file if present.
    const existing = this.fileToChat.get(info.path);
    if (existing) {
      const chat = this.chats.get(existing);
      if (chat) return { chatId: chat.chatId, state: chat.state };
    }
    const session = await this.buildSession(ws, SessionManager.open(info.path));
    const chat = this.makeLiveChat(ws, session);
    return { chatId: chat.chatId, state: chat.state };
  }

  async getChat(chatId: string): Promise<ChatState> {
    return this.getChatOrThrow(chatId).state;
  }

  private getChatOrThrow(chatId: string): LiveChat {
    const chat = this.chats.get(chatId);
    if (!chat) throw new Error("chat not found");
    return chat;
  }

  /* ---------------------------------------------------------------- */
  /* Actions                                                           */
  /* ---------------------------------------------------------------- */

  async sendMessage(chatId: string, text: string, mode: SendMode): Promise<SendResult> {
    const chat = this.getChatOrThrow(chatId);
    const session = chat.session;
    chat.state.generation += 1;

    if (mode === "steer") {
      await session.steer(text);
      return { accepted: true };
    }
    if (mode === "followUp") {
      await session.followUp(text);
      return { accepted: true };
    }

    // Normal send: return 202 once preflight accepts/queues; the run streams via SSE.
    return new Promise<SendResult>((resolve) => {
      session
        .prompt(text, {
          preflightResult: (ok) => resolve({ accepted: ok, reason: ok ? undefined : "prompt rejected" }),
        })
        .catch((err) => resolve({ accepted: false, reason: err?.message ?? "prompt failed" }));
    });
  }

  async abort(chatId: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    await chat.session.abort();
    chat.state.queue = { steering: [], followUp: [] };
  }

  async setModel(chatId: string, provider: string, modelId: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    const model = this.modelRuntime.getModel(provider, modelId);
    if (!model) throw new Error(`model not found: ${provider}/${modelId}`);
    await chat.session.setModel(model);
    chat.state.model = `${provider}/${modelId}`;
  }

  async setThinkingLevel(chatId: string, level: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    chat.session.setThinkingLevel(level as never);
    chat.state.thinkingLevel = level;
  }

  async setTools(chatId: string, mode: "readonly" | "full"): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    const names = mode === "readonly" ? READONLY_TOOLS : chat.session.getAllTools().map((t) => t.name);
    chat.session.setActiveToolsByName(names);
    chat.state.tools = mode;
    chat.state.activeToolNames = chat.session.getActiveToolNames();
  }

  async rename(chatId: string, name: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    chat.session.setSessionName(name);
    chat.state.name = name;
  }

  async compact(chatId: string): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    await chat.session.compact();
  }

  async extensionDialogResponse(chatId: string, requestId: string, value: string | boolean | null): Promise<void> {
    const chat = this.getChatOrThrow(chatId);
    const pending = chat.pendingDialogs.get(requestId);
    if (pending) {
      chat.pendingDialogs.delete(requestId);
      pending.resolve(value === null ? undefined : value);
    }
  }

  async dispose(chatId: string): Promise<void> {
    const chat = this.chats.get(chatId);
    if (!chat) return;
    chat.disposed = true;
    if (chat.flushTimer) clearTimeout(chat.flushTimer);
    for (const [, pending] of chat.pendingDialogs) pending.resolve(undefined);
    chat.pendingDialogs.clear();
    chat.listeners.clear();
    if (chat.session.sessionFile) this.fileToChat.delete(chat.session.sessionFile);
    chat.session.dispose();
    this.chats.delete(chatId);
  }

  subscribe(chatId: string, listener: (event: ChatEvent) => void): () => void {
    const chat = this.getChatOrThrow(chatId);
    chat.listeners.add(listener);
    return () => chat.listeners.delete(listener);
  }

  /* ---------------------------------------------------------------- */
  /* Event normalization                                               */
  /* ---------------------------------------------------------------- */

  private emit(chat: LiveChat, event: ChatEvent) {
    for (const l of chat.listeners) l(event);
  }

  private setStatus(chat: LiveChat, status: ChatState["status"]) {
    chat.state.status = status;
    this.emit(chat, { type: "status_change", status });
  }

  private upsertMessage(chat: LiveChat, msg: ChatMessage) {
    const idx = chat.state.messages.findIndex((m) => m.id === msg.id);
    if (idx >= 0) chat.state.messages[idx] = msg;
    else chat.state.messages.push(msg);
  }

  private scheduleFlush(chat: LiveChat) {
    if (chat.flushTimer || !chat.pendingAssistantId) return;
    chat.flushTimer = setTimeout(() => {
      chat.flushTimer = null;
      if (chat.disposed) return;
      if (chat.pendingAssistantId) {
        const m = chat.state.messages.find((x) => x.id === chat.pendingAssistantId);
        if (m) this.emit(chat, { type: "message_update", message: m });
      }
    }, 40);
  }

  private updateTool(chat: LiveChat, toolCallId: string, patch: Partial<{ status: "running" | "success" | "error"; isError: boolean; preview: string; name: string; argsSummary: string }>) {
    for (const m of chat.state.messages) {
      if (m.role !== "assistant") continue;
      const tc = m.toolCalls.find((t) => t.id === toolCallId);
      if (tc) {
        Object.assign(tc, patch);
        return;
      }
    }
  }

  private getTool(chat: LiveChat, toolCallId: string) {
    for (const m of chat.state.messages) {
      if (m.role !== "assistant") continue;
      const tc = m.toolCalls.find((t) => t.id === toolCallId);
      if (tc) return tc;
    }
    return { id: toolCallId, name: "tool", argsSummary: "", status: "running" as const, preview: "", isError: false };
  }

  private resultText(result: any): string {
    if (!result) return "";
    const content = result.content;
    if (Array.isArray(content)) {
      return content
        .filter((c) => c && c.type === "text")
        .map((c) => c.text ?? "")
        .join("\n");
    }
    if (typeof result === "string") return result;
    return "";
  }

  private handleEvent(chat: LiveChat, event: AgentSessionEvent) {
    if (chat.disposed) return;
    switch (event.type) {
      case "message_start": {
        const m = normalizeMessage(event.message);
        if (m) {
          this.upsertMessage(chat, m);
          this.emit(chat, { type: "message_start", message: m });
        }
        break;
      }
      case "message_update": {
        const m = normalizeMessage(event.message);
        if (m) {
          this.upsertMessage(chat, m);
          if (m.role === "assistant") {
            chat.pendingAssistantId = m.id;
            this.scheduleFlush(chat);
          }
        }
        break;
      }
      case "message_end": {
        const m = normalizeMessage(event.message);
        if (m) {
          this.upsertMessage(chat, m);
          if (chat.flushTimer) {
            clearTimeout(chat.flushTimer);
            chat.flushTimer = null;
          }
          chat.pendingAssistantId = null;
          this.emit(chat, { type: "message_end", message: m });
        }
        break;
      }
      case "tool_execution_start": {
        this.updateTool(chat, event.toolCallId, { status: "running", name: event.toolName, argsSummary: summarizeArgs(event.args) });
        this.emit(chat, { type: "tool_start", tool: this.getTool(chat, event.toolCallId) });
        break;
      }
      case "tool_execution_update": {
        this.updateTool(chat, event.toolCallId, { preview: truncatePreview(this.resultText(event.partialResult)) });
        this.emit(chat, { type: "tool_update", tool: this.getTool(chat, event.toolCallId) });
        break;
      }
      case "tool_execution_end": {
        this.updateTool(chat, event.toolCallId, {
          status: event.isError ? "error" : "success",
          isError: event.isError,
          preview: truncatePreview(this.resultText(event.result)),
        });
        this.emit(chat, { type: "tool_end", tool: this.getTool(chat, event.toolCallId) });
        break;
      }
      case "queue_update": {
        chat.state.queue = { steering: [...event.steering], followUp: [...event.followUp] };
        this.emit(chat, { type: "queue_update", steering: chat.state.queue.steering, followUp: chat.state.queue.followUp });
        break;
      }
      case "agent_start":
        this.emit(chat, { type: "agent_start" });
        this.setStatus(chat, "streaming");
        break;
      case "agent_settled":
        this.emit(chat, { type: "agent_settled" });
        this.setStatus(chat, "idle");
        break;
      case "compaction_start":
        this.setStatus(chat, "compacting");
        this.emit(chat, { type: "compaction_start" });
        break;
      case "compaction_end":
        this.setStatus(chat, "idle");
        this.emit(chat, { type: "compaction_end" });
        break;
      case "auto_retry_start":
        this.emit(chat, { type: "retry_start", attempt: event.attempt, maxAttempts: event.maxAttempts });
        break;
      case "auto_retry_end":
        this.emit(chat, { type: "retry_end", success: event.success });
        break;
      case "session_info_changed":
        if (event.name) chat.state.name = event.name;
        break;
      case "thinking_level_changed":
        chat.state.thinkingLevel = event.level;
        break;
      default:
        break;
    }
  }

  /* ---------------------------------------------------------------- */
  /* Extension UI context bridge                                       */
  /* ---------------------------------------------------------------- */

  private makeUIContext(chat: LiveChat): ExtensionUIContext {
    const dialog = (kind: string, title: string, message: string, options?: string[]): Promise<string | boolean | undefined> => {
      const requestId = nextId("dlg");
      return new Promise<string | boolean | undefined>((resolve) => {
        chat.pendingDialogs.set(requestId, { resolve });
        this.emit(chat, { type: "extension_dialog", requestId, kind, title, message, options });
      });
    };
    const ctx = {
      select: (title: string, options: string[]) => dialog("select", title, "", options) as Promise<string | undefined>,
      confirm: (title: string, message: string) => dialog("confirm", title, message) as Promise<boolean>,
      input: (title: string, placeholder?: string) => dialog("input", title, placeholder ?? "") as Promise<string | undefined>,
      notify: (message: string, type?: "info" | "warning" | "error") => this.emit(chat, { type: "notification", message, level: type ?? "info" }),
      onTerminalInput: () => () => {},
      setStatus: () => {},
      setWorkingMessage: () => {},
      setWorkingVisible: () => {},
      setWorkingIndicator: () => {},
      setHiddenThinkingLabel: () => {},
      setWidget: () => {},
      setFooter: () => {},
      setHeader: () => {},
      setTitle: () => {},
      pasteToEditor: (text: string) => this.emit(chat, { type: "notification", message: text, level: "info" }),
      setEditorText: () => {},
      getEditorText: () => "",
      editor: (title: string, prefill?: string) => dialog("editor", title, prefill ?? "") as Promise<string | undefined>,
      addAutocompleteProvider: () => {},
      setEditorComponent: () => {},
      getEditorComponent: () => undefined,
      theme: globalTheme(),
      getAllThemes: () => [] as { name: string; path: string | undefined }[],
      getTheme: () => undefined,
      setTheme: () => ({ success: false, error: "Theme switching not supported in browser UI" }),
      getToolsExpanded: () => false,
      setToolsExpanded: () => {},
      custom: (() => new Promise(() => {})) as unknown as ExtensionUIContext["custom"],
    };
    return ctx as unknown as ExtensionUIContext;
  }
}
