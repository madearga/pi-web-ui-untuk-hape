/**
 * Security middleware: CSRF, Origin/Host checks, CSP/security headers.
 *
 * - Binds only to 127.0.0.1 (enforced at listen time).
 * - No CORS.
 * - Random per-process same-origin CSRF token in bootstrap, required in the
 *   `x-csrf-token` header on every mutation.
 * - Rejects cross-site Origin / Sec-Fetch-Site.
 * - Allows only loopback Host + explicitly configured Tailscale Serve
 *   hostnames; rejects other Host / forwarded host.
 * - Trusts forwarded host/protocol headers only when the immediate proxy
 *   connection is from loopback.
 */
import crypto from "node:crypto";
import type { NextFunction, Request, Response } from "express";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "[::1]", "::1"]);

export interface SecurityOptions {
  /** Extra hostnames allowed (e.g. Tailscale Serve hostnames). */
  allowedHosts?: string[];
}

export class Security {
  readonly csrfToken: string;
  private allowedHosts: Set<string>;
  constructor(opts: SecurityOptions) {
    this.csrfToken = crypto.randomBytes(24).toString("hex");
    this.allowedHosts = new Set((opts.allowedHosts ?? []).map((h) => h.toLowerCase()));
  }

  private isLoopbackRemote(req: Request): boolean {
    const addr = req.socket.remoteAddress ?? "";
    return addr === "127.0.0.1" || addr === "::1" || addr === "::ffff:127.0.0.1";
  }

  private hostAllowed(host: string): boolean {
    const h = host.toLowerCase();
    // strip port
    const bare = h.startsWith("[") ? h.slice(0, h.indexOf("]") + 1) : h.split(":")[0];
    if (LOOPBACK_HOSTS.has(bare)) return true;
    return this.allowedHosts.has(h) || this.allowedHosts.has(bare);
  }

  /** Validate Host header. Throws on disallowed host. */
  validateHost(req: Request): void {
    const host = req.headers.host;
    if (!host) throw new Error("Missing Host header");
    if (!this.hostAllowed(host)) throw new Error(`Host not allowed: ${host}`);
  }

  /** Derive the effective origin, trusting forwarded headers only from loopback. */
  effectiveOrigin(req: Request): string {
    const proto = this.isLoopbackRemote(req) ? (req.headers["x-forwarded-proto"] as string) || "http" : "http";
    const host = this.isLoopbackRemote(req) ? (req.headers["x-forwarded-host"] as string) || req.headers.host : req.headers.host;
    return `${proto}://${host}`;
  }

  /** Validate CSRF + Origin for a mutation request. Throws on failure. */
  validateMutation(req: Request): void {
    const token = req.headers["x-csrf-token"];
    if (typeof token !== "string" || token !== this.csrfToken) {
      throw new Error("Invalid or missing CSRF token");
    }
    const origin = req.headers.origin;
    if (origin) {
      const effective = this.effectiveOrigin(req);
      if (origin !== effective) {
        throw new Error(`Cross-origin request rejected: ${origin}`);
      }
    }
    const secFetchSite = req.headers["sec-fetch-site"];
    if (secFetchSite && secFetchSite !== "same-origin" && secFetchSite !== "none") {
      throw new Error(`Cross-site request rejected: ${secFetchSite}`);
    }
  }

  /** Apply security headers to a response. */
  applyHeaders(req: Request, res: Response): void {
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("X-Frame-Options", "DENY");
    res.setHeader("Referrer-Policy", "no-referrer");
    res.setHeader("X-XSS-Protection", "0");
    res.setHeader(
      "Content-Security-Policy",
      [
        "default-src 'self'",
        "script-src 'self'",
        "style-src 'self' 'unsafe-inline'",
        "img-src 'self' data:",
        "connect-src 'self'",
        "font-src 'self'",
        "object-src 'none'",
        "base-uri 'self'",
        "frame-ancestors 'none'",
      ].join("; "),
    );
    // no-cache for API responses
    if (req.path.startsWith("/api/")) {
      res.setHeader("Cache-Control", "no-store, no-cache, must-revalidate, proxy-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
    }
  }
}

export function createSecurityMiddleware(security: Security) {
  return (req: Request, res: Response, next: NextFunction) => {
    try {
      security.validateHost(req);
      security.applyHeaders(req, res);
      const isMutation = !["GET", "HEAD", "OPTIONS"].includes(req.method);
      if (isMutation) security.validateMutation(req);
      next();
    } catch (err) {
      res.status(403).json({ error: "forbidden", message: (err as Error).message, status: 403 });
    }
  };
}
