/**
 * Shared, browser-safe protocol types for pi-web-ui.
 *
 * This module is imported by BOTH the server (Node ESM) and the web UI (Vite).
 * It must never import Node-only modules. All wire types are validated with Zod
 * on the server and consumed as plain types on the client.
 */
import { z } from "zod";

/* ------------------------------------------------------------------ */
/* Models                                                              */
/* ------------------------------------------------------------------ */

export const modelInfoSchema = z.object({
  provider: z.string(),
  id: z.string(),
  label: z.string(),
  supportsThinking: z.boolean(),
  thinkingLevels: z.array(z.string()),
});
export type ModelInfo = z.infer<typeof modelInfoSchema>;

/* ------------------------------------------------------------------ */
/* Sessions                                                            */
/* ------------------------------------------------------------------ */

export const sessionSummarySchema = z.object({
  id: z.string(),
  path: z.string(),
  name: z.string().optional(),
  cwd: z.string(),
  messageCount: z.number(),
  firstMessage: z.string(),
  created: z.number(),
  modified: z.number(),
});
export type SessionSummary = z.infer<typeof sessionSummarySchema>;

/* ------------------------------------------------------------------ */
/* Workspace                                                           */
/* ------------------------------------------------------------------ */

export const workspaceOpenSchema = z.object({
  path: z.string().min(1),
});
export type WorkspaceOpen = z.infer<typeof workspaceOpenSchema>;

export const workspaceInfoSchema = z.object({
  id: z.string(),
  path: z.string(),
  name: z.string(),
  trust: z.object({
    trusted: z.boolean(),
    hasTrustResources: z.boolean(),
    options: z.array(
      z.object({
        label: z.string(),
        trusted: z.boolean(),
      }),
    ),
  }),
  models: z.array(modelInfoSchema),
  sessions: z.array(sessionSummarySchema),
});
export type WorkspaceInfo = z.infer<typeof workspaceInfoSchema>;

/* ------------------------------------------------------------------ */
/* Chat messages (normalized)                                         */
/* ------------------------------------------------------------------ */

export const toolCallViewSchema = z.object({
  id: z.string(),
  name: z.string(),
  argsSummary: z.string(),
  status: z.enum(["running", "success", "error"]),
  preview: z.string(),
  isError: z.boolean(),
});
export type ToolCallView = z.infer<typeof toolCallViewSchema>;

export const chatMessageSchema = z.discriminatedUnion("role", [
  z.object({
    id: z.string(),
    role: z.literal("user"),
    text: z.string(),
    timestamp: z.number(),
  }),
  z.object({
    id: z.string(),
    role: z.literal("assistant"),
    text: z.string(),
    thinking: z.string(),
    toolCalls: z.array(toolCallViewSchema),
    status: z.enum(["streaming", "done", "error"]),
    error: z.string().optional(),
    timestamp: z.number(),
  }),
  z.object({
    id: z.string(),
    role: z.literal("tool"),
    toolCallId: z.string(),
    toolName: z.string(),
    argsSummary: z.string(),
    status: z.enum(["running", "success", "error"]),
    preview: z.string(),
    isError: z.boolean(),
    timestamp: z.number(),
  }),
]);
export type ChatMessage = z.infer<typeof chatMessageSchema>;

export const chatStatusSchema = z.enum([
  "idle",
  "streaming",
  "stopping",
  "compacting",
  "error",
]);
export type ChatStatus = z.infer<typeof chatStatusSchema>;

export const chatStateSchema = z.object({
  id: z.string(),
  workspaceId: z.string(),
  sessionId: z.string(),
  sessionFile: z.string().optional(),
  cwd: z.string(),
  name: z.string(),
  model: z.string().optional(),
  thinkingLevel: z.string(),
  tools: z.enum(["readonly", "full"]),
  activeToolNames: z.array(z.string()),
  status: chatStatusSchema,
  generation: z.number(),
  messages: z.array(chatMessageSchema),
  queue: z.object({
    steering: z.array(z.string()),
    followUp: z.array(z.string()),
  }),
  error: z.string().optional(),
});
export type ChatState = z.infer<typeof chatStateSchema>;

/* ------------------------------------------------------------------ */
/* Chat events (SSE)                                                   */
/* ------------------------------------------------------------------ */

export const chatEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("snapshot"), chat: chatStateSchema }),
  z.object({ type: z.literal("message_start"), message: chatMessageSchema }),
  z.object({ type: z.literal("message_update"), message: chatMessageSchema }),
  z.object({ type: z.literal("message_end"), message: chatMessageSchema }),
  z.object({ type: z.literal("tool_start"), tool: toolCallViewSchema }),
  z.object({ type: z.literal("tool_update"), tool: toolCallViewSchema }),
  z.object({ type: z.literal("tool_end"), tool: toolCallViewSchema }),
  z.object({
    type: z.literal("queue_update"),
    steering: z.array(z.string()),
    followUp: z.array(z.string()),
  }),
  z.object({ type: z.literal("status_change"), status: chatStatusSchema }),
  z.object({ type: z.literal("compaction_start") }),
  z.object({ type: z.literal("compaction_end") }),
  z.object({ type: z.literal("retry_start"), attempt: z.number(), maxAttempts: z.number() }),
  z.object({ type: z.literal("retry_end"), success: z.boolean() }),
  z.object({ type: z.literal("agent_start") }),
  z.object({ type: z.literal("agent_settled") }),
  z.object({ type: z.literal("error"), message: z.string() }),
  z.object({ type: z.literal("extension_dialog"), requestId: z.string(), kind: z.string(), title: z.string(), message: z.string(), options: z.array(z.string()).optional() }),
  z.object({ type: z.literal("notification"), message: z.string(), level: z.enum(["info", "warning", "error"]) }),
]);
export type ChatEvent = z.infer<typeof chatEventSchema>;

/* ------------------------------------------------------------------ */
/* Requests / responses                                                */
/* ------------------------------------------------------------------ */

export const createChatSchema = z.object({ workspaceId: z.string() });
export type CreateChat = z.infer<typeof createChatSchema>;

export const resumeChatSchema = z.object({ workspaceId: z.string(), sessionId: z.string() });
export type ResumeChat = z.infer<typeof resumeChatSchema>;

export const sendMessageSchema = z.object({
  text: z.string().min(1).max(200_000),
  mode: z.enum(["normal", "steer", "followUp"]).default("normal"),
});
export type SendMessage = z.infer<typeof sendMessageSchema>;

export const patchConfigSchema = z.object({
  model: z
    .object({ provider: z.string(), id: z.string() })
    .optional(),
  thinkingLevel: z.string().optional(),
  tools: z.enum(["readonly", "full"]).optional(),
});
export type PatchConfig = z.infer<typeof patchConfigSchema>;

export const renameSchema = z.object({ name: z.string().min(1).max(200) });
export type Rename = z.infer<typeof renameSchema>;

export const extensionDialogResponseSchema = z.object({
  requestId: z.string(),
  value: z.union([z.string(), z.boolean(), z.null()]),
});
export type ExtensionDialogResponse = z.infer<typeof extensionDialogResponseSchema>;

export const bootstrapSchema = z.object({
  app: z.object({
    version: z.string(),
    host: z.string(),
    port: z.number(),
    workspaceRoots: z.array(z.string()),
  }),
  pi: z.object({
    version: z.string(),
    agentDir: z.string(),
    sessionDir: z.string(),
    authenticatedModels: z.array(modelInfoSchema),
    hasAuth: z.boolean(),
  }),
  csrfToken: z.string(),
  recentWorkspaces: z.array(z.string()),
});
export type Bootstrap = z.infer<typeof bootstrapSchema>;

/* ------------------------------------------------------------------ */
/* Error shape                                                         */
/* ------------------------------------------------------------------ */

export const apiErrorSchema = z.object({
  error: z.string(),
  message: z.string(),
  status: z.number(),
});
export type ApiError = z.infer<typeof apiErrorSchema>;

export const okSchema = z.object({ ok: z.literal(true) });
export type Ok = z.infer<typeof okSchema>;
