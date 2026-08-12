# pi-web-ui

A local, private, responsive web UI for the [Pi coding agent](https://github.com/earendil-works/pi-coding-agent). The browser is **only a control surface** — Pi stays the agent and source of truth (models, auth, settings, tools, resources, sessions). This app never re-implements Pi; it drives the real Pi SDK (`@earendil-works/pi-coding-agent@0.84.1`) on the same machine.

## ⚠️ Security model — read this first

- **Pi has no built-in sandbox.** It runs with your host-user permissions and can read, write, and execute anything you can. This web UI does not change that.
- The server **binds only to `127.0.0.1`** (loopback). There is **no CORS**, no public hosting, no telemetry, no analytics, no Funnel.
- **Tailscale controls network access, it does not sandbox Pi.** If you expose this via Tailscale Serve, anyone in your tailnet with access to the URL can drive Pi with your credentials. Restrict with ACLs/grants to your own user.
- Every mutation requires a per-process CSRF token (returned by `/api/bootstrap` and sent in the `x-csrf-token` header). Cross-site `Origin`/`Sec-Fetch-Site` and non-loopback `Host` headers are rejected.
- `WORKSPACE_ROOTS` (platform path-delimited, default `$HOME`) restricts which directories can be opened. Paths are canonicalized with `realpath` and checked with filesystem-aware descendant logic, so symlink escapes are blocked. To allow a mounted disk, add it to `WORKSPACE_ROOTS`.
- The server never returns or logs API keys, OAuth tokens, auth headers, auth-file contents, raw env, private keys, `.env`, or arbitrary files. A defense-in-depth redactor scrubs any string that could surface in an error or tool preview.
- CSP is set via explicit headers (no CDN assets), `Referrer-Policy: no-referrer`, `X-Frame-Options: DENY`.

## Features

- Choose a project (workspace) and create or resume a **native Pi session**.
- Stream assistant text, thinking, and tool activity over native SSE.
- Send, **steer** (interrupt), **follow-up** (queue), **stop/abort**, and see queue state.
- Choose **model**, **thinking level**, and **read-only vs full tools** while idle.
- Rename, compact, and respond to extension dialogs (select/confirm/input) bridged from the SDK's non-TUI UI context.
- Desktop sidebar + mobile drawer (down to 320px), light/dark system themes, reduced-motion support.
- Reconnect-safe SSE: monotonic event IDs, bounded replay buffer, reconcile by stable item IDs (no duplicates).

## Requirements

- Node `>=22.19` (tested on 22.22.3 and 26.4.0).
- npm 10+.
- A working Pi install (`pi` on PATH) with authenticated models. If no model is authenticated, the UI tells you to run `pi` and `/login` locally — there is no browser credential form.

## Install

```bash
npm install
npx playwright install chromium   # for e2e tests
```

## Run

```bash
# Development (Vite on :5173 proxying /api to the server on :4783)
npm run dev

# Production build
npm run build

# Production server (compiled, serves built frontend + API from one process)
npm start
```

`npm start` binds literally to `127.0.0.1` on port `4783` (override with `PORT`, validated 1024–65535), prints the exact local URL, and fails clearly on `EADDRINUSE`. There is no `HOST` override that widens exposure.

## Verification

```bash
npm run typecheck
npm test                 # unit + supertest (uses the deterministic fake adapter — never sends a paid model request)
npm run test:e2e         # Playwright Chromium against the fake-adapter server
npm run build
npm start                # then open http://127.0.0.1:4783
```

Default tests use a **deterministic fake Pi adapter** so they never spend model tokens. The real adapter is exercised only by an opt-in smoke (`npm run smoke:real`) and by running the app yourself.

## Tailscale Serve (private HTTPS access from another device)

After `npm start` is running locally:

```bash
tailscale serve --bg http://127.0.0.1:4783   # substitute PORT if changed
tailscale serve status
```

This gives you a private `https://<machine>.<tailnet>.ts.net/` URL reachable only by devices in your tailnet. `--bg` persists the Serve config across restarts but does **not** start the Node app. Restrict the URL to your own user with ACLs/grants; do **not** enable Funnel. If you use a custom Serve hostname, add it to `ALLOWED_TAILSCALE_HOSTS` (comma-separated) so the Host check accepts it.

## Architecture

```
src/
  shared/protocol.ts        Zod wire types (browser-safe, shared by server + UI)
  server/
    index.ts                production entry (bind 127.0.0.1, PORT validation, EADDRINUSE)
    app.ts                  Express app factory (used by tests too)
    routes.ts               Zod-validated API routes, consistent JSON errors
    security.ts             CSRF / Origin / Host checks, CSP headers
    paths.ts                WORKSPACE_ROOTS + realpath descendant checks
    redact.ts               secret redaction safety net
    sse.ts                  SSE helpers (heartbeat, replay, bounded buffer)
    adapter/
      types.ts              PiAdapter interface
      fake.ts               deterministic fake adapter (tests)
      real.ts               real Pi 0.84.1 adapter (one AgentSession per chat)
      normalize.ts          AgentMessage -> ChatMessage normalization
  web/                      React + Vite UI (App, Sidebar, Controls, MessageList, Composer, Markdown)
tests/                      vitest + supertest
e2e/                        Playwright Chromium
```

### Pi integration notes

- One `createAgentSession` + `SessionManager` per live web chat. `chatId -> session` and `sessionFile -> chatId` are tracked so a native session file is never opened by two live `AgentSession` instances in this process; a second browser attaches to the existing live chat.
- The same native session must not run concurrently from another dashboard process or terminal.
- New browser chats default to **read-only tools** (`read`, `grep`, `find`, `ls`). Full tools (including extension tools) can be enabled while idle via the SDK's `setActiveToolsByName`. Read-only is a **model-tool allowlist, not an OS sandbox**.
- Models are listed from Pi's `ModelRuntime` (never hard-coded). If none are authenticated, the UI tells you to run `pi` + `/login`.
- `prompt()` is used with `preflightResult` so the HTTP endpoint returns `202` once accepted/queued; the run streams separately over SSE. Completion is signaled by the `prompt()` promise (full accepted run incl. retries) plus `agent_settled` and idle status.
- Project trust is respected: if a workspace has trust-requiring resources (`.pi` or `.agents/skills`) and no stored decision, the UI asks before loading them. Trust is never silently approved.
- Extension `select`/`confirm`/`input`/`notify` are bridged to browser dialogs/notifications and matched by request ID. TUI-only custom UI returns a documented safe fallback. Security questions are never auto-confirmed.

## Autostart

The dashboard runs only while `npm start` is active. See the final report for the autostart question — an OS-native service is **not** installed without your explicit confirmation.

## Known limitations

- The installed Pi SDK is `0.84.1`. Extension UI that requires a full TUI (custom components, widgets, footer/header factories) is not rendered in the browser; those calls return a safe fallback and a notice.
- `createAgentSessionRuntime` (in-place new/resume/fork replacement) is not used; new/resume are handled by creating a fresh `AgentSession` per chat, which is sufficient for this control surface.
