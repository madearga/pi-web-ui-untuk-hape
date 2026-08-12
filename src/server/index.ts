/**
 * Production server entry.
 *
 * Binds literally to 127.0.0.1 (no HOST override that widens exposure), default
 * TCP port 4783, validates PORT override 1024-65535, prints the exact local
 * URL, and fails clearly on EADDRINUSE.
 */
import { createApp } from "./app.js";
import { FakeAdapter } from "./adapter/fake.js";
import { RealAdapter } from "./adapter/real.js";
import { resolveWorkspaceRoots } from "./paths.js";

const HOST = "127.0.0.1";
const DEFAULT_PORT = 4783;

function parsePort(raw: string | undefined): number {
  if (!raw) return DEFAULT_PORT;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1024 || n > 65535) {
    throw new Error(`Invalid PORT "${raw}": must be an integer in 1024-65535`);
  }
  return n;
}

async function main() {
  const port = parsePort(process.env.PORT);
  const workspaceRoots = resolveWorkspaceRoots();
  const allowedHosts = (process.env.ALLOWED_TAILSCALE_HOSTS ?? "")
    .split(",")
    .map((h) => h.trim())
    .filter(Boolean);

  const adapter =
    process.env.PI_WEB_UI_ADAPTER === "fake"
      ? new FakeAdapter({ delayMs: 5 })
      : await RealAdapter.create({ workspaceRoots });
  const app = createApp({ adapter, port, workspaceRoots, allowedHosts });

  const server = app.listen(port, HOST, () => {
    console.log(`pi-web-ui running at http://${HOST}:${port}`);
    console.log(`Workspace roots: ${workspaceRoots.join(", ")}`);
  });

  server.on("error", (err: NodeJS.ErrnoException) => {
    if (err.code === "EADDRINUSE") {
      console.error(`FATAL: port ${port} is already in use. Stop the other process or set PORT to a free port in 1024-65535.`);
      process.exit(1);
    }
    console.error("FATAL:", err.message);
    process.exit(1);
  });
}

main().catch((err) => {
  console.error("FATAL:", err.message);
  process.exit(1);
});
