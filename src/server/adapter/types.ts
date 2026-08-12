/**
 * Pi adapter interface.
 *
 * The server talks to Pi exclusively through this interface. A deterministic
 * fake implementation is used in tests so default tests NEVER send a paid
 * model request. The real implementation wraps the @earendil-works/pi-coding-agent
 * SDK (0.84.1).
 */
import type {
  Bootstrap,
  ChatEvent,
  ChatState,
  ModelInfo,
  SessionSummary,
  WorkspaceInfo,
} from "../../shared/protocol.js";

export type SendMode = "normal" | "steer" | "followUp";

export interface SendResult {
  /** true when the prompt was accepted/queued (HTTP 202). */
  accepted: boolean;
  /** Reason when rejected. */
  reason?: string;
}

export interface ChatHandle {
  chatId: string;
  state: ChatState;
}

export interface PiAdapter {
  /** Non-secret app/Pi status + recent workspace hints. */
  getBootstrap(): Promise<Bootstrap>;

  /** Open a workspace by path; returns opaque id + diagnostics + models + sessions. */
  openWorkspace(path: string): Promise<WorkspaceInfo>;

  /** List saved sessions for a workspace. */
  listSessions(workspaceId: string): Promise<SessionSummary[]>;

  /** Create a new native Pi session in a workspace. */
  createChat(workspaceId: string): Promise<ChatHandle>;

  /** Resume an existing native Pi session by opaque session id. */
  resumeChat(workspaceId: string, sessionId: string): Promise<ChatHandle>;

  /** Full snapshot of a live chat. */
  getChat(chatId: string): Promise<ChatState>;

  /** Send a prompt (normal/steer/followUp). Resolves once accepted/queued. */
  sendMessage(chatId: string, text: string, mode: SendMode): Promise<SendResult>;

  /** Abort the current run and clear queued messages. */
  abort(chatId: string): Promise<void>;

  /** Change model / thinking / tools while idle. */
  setModel(chatId: string, provider: string, modelId: string): Promise<void>;
  setThinkingLevel(chatId: string, level: string): Promise<void>;
  setTools(chatId: string, mode: "readonly" | "full"): Promise<void>;

  /** Rename the session. */
  rename(chatId: string, name: string): Promise<void>;

  /** Compact the session context. */
  compact(chatId: string): Promise<void>;

  /** Respond to a pending extension dialog request. */
  extensionDialogResponse(chatId: string, requestId: string, value: string | boolean | null): Promise<void>;

  /** Dispose a live chat (frees the native session). */
  dispose(chatId: string): Promise<void>;

  /** Subscribe to normalized chat events. Returns unsubscribe. */
  subscribe(chatId: string, listener: (event: ChatEvent) => void): () => void;

  /** List authenticated models (never hard-coded). */
  listModels(): Promise<ModelInfo[]>;
}
