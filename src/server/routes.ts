/**
 * API routes. Zod-validated, consistent JSON error shape, no prod stack
 * traces, small request-body limits.
 */
import { Router, type Response } from "express";
import { z } from "zod";
import {
  apiErrorSchema,
  bootstrapSchema,
  chatStateSchema,
  createChatSchema,
  extensionDialogResponseSchema,
  patchConfigSchema,
  renameSchema,
  resumeChatSchema,
  sendMessageSchema,
  workspaceOpenSchema,
} from "../shared/protocol.js";
import type { PiAdapter } from "./adapter/types.js";
import { redactError } from "./redact.js";
import { resolveWorkspacePath } from "./paths.js";
import type { Security } from "./security.js";
import { SSEConnection } from "./sse.js";

function sendError(res: Response, status: number, message: string) {
  const body = { error: "error", message: redactError(message), status };
  apiErrorSchema.parse(body);
  res.status(status).json(body);
}

function parseBody<T>(schema: z.ZodType<T>, body: unknown): { ok: true; data: T } | { ok: false; error: string } {
  const result = schema.safeParse(body);
  if (!result.success) {
    return { ok: false, error: result.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ") };
  }
  return { ok: true, data: result.data };
}

export interface ApiRouterOptions {
  adapter: PiAdapter;
  security: Security;
  workspaceRoots: string[];
}

export function createApiRouter(opts: ApiRouterOptions): Router {
  const router = Router();
  const { adapter, security, workspaceRoots } = opts;

  router.get("/health", (_req, res) => {
    res.json({ ok: true, status: "ok" });
  });

  router.get("/bootstrap", async (_req, res) => {
    try {
      const bootstrap = await adapter.getBootstrap();
      bootstrap.csrfToken = security.csrfToken;
      bootstrap.app.workspaceRoots = workspaceRoots;
      bootstrapSchema.parse(bootstrap);
      res.json(bootstrap);
    } catch (err) {
      sendError(res, 500, (err as Error).message);
    }
  });

  router.post("/workspaces/open", async (req, res) => {
    const parsed = parseBody(workspaceOpenSchema, req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      const realPath = resolveWorkspacePath(parsed.data.path, workspaceRoots);
      const info = await adapter.openWorkspace(realPath);
      res.json(info);
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.post("/workspaces/:id/trust", async (req, res) => {
    const parsed = parseBody(z.object({ trusted: z.boolean() }), req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      await (adapter as unknown as { setWorkspaceTrust(id: string, t: boolean): Promise<void> }).setWorkspaceTrust(req.params.id, parsed.data.trusted);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.get("/workspaces/:id/sessions", async (req, res) => {
    try {
      const sessions = await adapter.listSessions(req.params.id);
      res.json({ sessions });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.post("/chats", async (req, res) => {
    const parsed = parseBody(createChatSchema, req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      const handle = await adapter.createChat(parsed.data.workspaceId);
      chatStateSchema.parse(handle.state);
      res.status(201).json(handle.state);
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.post("/chats/resume", async (req, res) => {
    const parsed = parseBody(resumeChatSchema, req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      const handle = await adapter.resumeChat(parsed.data.workspaceId, parsed.data.sessionId);
      chatStateSchema.parse(handle.state);
      res.status(201).json(handle.state);
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.get("/chats/:id", async (req, res) => {
    try {
      const state = await adapter.getChat(req.params.id);
      chatStateSchema.parse(state);
      res.json(state);
    } catch (err) {
      sendError(res, 404, (err as Error).message);
    }
  });

  router.get("/chats/:id/events", async (req, res) => {
    try {
      const state = await adapter.getChat(req.params.id);
      const conn = new SSEConnection(res);
      const lastEventId = req.headers["last-event-id"];
      const lastId = typeof lastEventId === "string" && /^\d+$/.test(lastEventId) ? parseInt(lastEventId, 10) : 0;
      if (lastId > 0) {
        conn.replayAfter(lastId);
      } else {
        conn.sendSnapshot(state);
      }
      conn.attach((listener) => adapter.subscribe(req.params.id, listener));
    } catch (err) {
      sendError(res, 404, (err as Error).message);
    }
  });

  router.post("/chats/:id/messages", async (req, res) => {
    const parsed = parseBody(sendMessageSchema, req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      const result = await adapter.sendMessage(req.params.id, parsed.data.text, parsed.data.mode);
      if (!result.accepted) {
        return sendError(res, 409, result.reason ?? "prompt rejected");
      }
      res.status(202).json({ ok: true, accepted: true });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.post("/chats/:id/abort", async (req, res) => {
    try {
      await adapter.abort(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.patch("/chats/:id/config", async (req, res) => {
    const parsed = parseBody(patchConfigSchema, req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      if (parsed.data.model) {
        await adapter.setModel(req.params.id, parsed.data.model.provider, parsed.data.model.id);
      }
      if (parsed.data.thinkingLevel !== undefined) {
        await adapter.setThinkingLevel(req.params.id, parsed.data.thinkingLevel);
      }
      if (parsed.data.tools !== undefined) {
        await adapter.setTools(req.params.id, parsed.data.tools);
      }
      const state = await adapter.getChat(req.params.id);
      res.json(state);
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.post("/chats/:id/rename", async (req, res) => {
    const parsed = parseBody(renameSchema, req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      await adapter.rename(req.params.id, parsed.data.name);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.post("/chats/:id/compact", async (req, res) => {
    try {
      await adapter.compact(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.post("/chats/:id/extension-dialog", async (req, res) => {
    const parsed = parseBody(extensionDialogResponseSchema, req.body);
    if (!parsed.ok) return sendError(res, 400, parsed.error);
    try {
      await adapter.extensionDialogResponse(req.params.id, parsed.data.requestId, parsed.data.value);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  router.delete("/chats/:id", async (req, res) => {
    try {
      await adapter.dispose(req.params.id);
      res.json({ ok: true });
    } catch (err) {
      sendError(res, 400, (err as Error).message);
    }
  });

  return router;
}
