/**
 * Express app factory. Used by both the production entry (index.ts) and tests
 * (supertest with the fake adapter).
 */
import express, { type Express } from "express";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { PiAdapter } from "./adapter/types.js";
import { resolveWorkspaceRoots } from "./paths.js";
import { createApiRouter } from "./routes.js";
import { createSecurityMiddleware, Security } from "./security.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface CreateAppOptions {
  adapter: PiAdapter;
  port: number;
  workspaceRoots?: string[];
  allowedHosts?: string[];
  /** Directory containing the built frontend (index.html). */
  staticDir?: string;
}

export function createApp(opts: CreateAppOptions): Express {
  const app = express();
  const security = new Security({ allowedHosts: opts.allowedHosts });
  const workspaceRoots = opts.workspaceRoots ?? resolveWorkspaceRoots();

  app.disable("x-powered-by");
  app.use(createSecurityMiddleware(security));
  app.use(express.json({ limit: "1mb" }));

  app.use("/api", createApiRouter({ adapter: opts.adapter, security, workspaceRoots }));

  const staticDir = opts.staticDir ?? path.resolve(__dirname, "../../dist-web");
  if (fs.existsSync(path.join(staticDir, "index.html"))) {
    app.use(express.static(staticDir, { index: "index.html", maxAge: "1h" }));
    app.get(/^\/(?!api\/).*/, (_req, res) => {
      res.sendFile(path.join(staticDir, "index.html"));
    });
  }

  // 404 for unknown API routes
  app.use("/api", (_req, res) => {
    res.status(404).json({ error: "not_found", message: "Not found", status: 404 });
  });

  // Final error handler (no stack traces in production)
  app.use((err: unknown, _req: express.Request, res: express.Response, _next: express.NextFunction) => {
    const status = (err as { status?: number }).status ?? 500;
    const message = (err as Error).message ?? "Internal server error";
    res.status(status).json({ error: "error", message, status });
  });

  return app;
}
