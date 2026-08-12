/**
 * Secret redaction safety net.
 *
 * The server never returns/logs API keys, OAuth tokens, auth headers,
 * auth-file contents, raw env, private keys, .env, or arbitrary files. This
 * module is a defense-in-depth scrubber applied to any string that could
 * surface in an error message or tool-output preview.
 */
const SECRET_PATTERNS: RegExp[] = [
  // Bearer / Basic auth headers
  /(authorization|proxy-authorization)\s*[:=]\s*[^\s,;]+/gi,
  // API keys / tokens (common env-style names)
  /\b(api[_-]?key|apikey|access[_-]?token|auth[_-]?token|secret[_-]?key|client[_-]?secret|private[_-]?key|password|passwd|token)\b\s*[:=]\s*["']?[^\s"',;]+/gi,
  // sk-... style keys
  /\bsk-[A-Za-z0-9_\-]{8,}\b/g,
  // PEM private key blocks
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  // Generic long hex/base64 secrets
  /\b[0-9a-fA-F]{32,}\b/g,
  /\b[A-Za-z0-9+/]{40,}={0,2}\b/g,
];

export function redact(input: string): string {
  if (!input) return input;
  let out = input;
  for (const re of SECRET_PATTERNS) {
    out = out.replace(re, "[REDACTED]");
  }
  return out;
}

export function redactError(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  return redact(msg);
}
