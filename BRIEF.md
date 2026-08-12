# pi-web-ui — Full Build Brief (captain's Pi dashboard)

Build a complete local, private, responsive web UI for the Pi coding agent. Work autonomously through implementation, testing, launch, and fixing. Do NOT stop at a plan/scaffold/mockup. Do not ask aesthetic questions — make sensible choices and finish.

## Project location & environment (already discovered — trust this)
- Project root: `/Users/madearga/firstmate/pi-web-ui` (empty except package.json + package-lock.json + CHECKLIST.md).
- `pi` = `/opt/homebrew/bin/pi` v0.84.1. Node v22.22.3 (satisfies >=22.19.0; Node 24 not installed — use 22.22.3). npm 10.9.8.
- `PI_CODING_AGENT_DIR` and `PI_CODING_AGENT_SESSION_DIR`: **unset**. Defaults apply (agent dir `~/.pi/agent`, sessions in its `sessions/` child). Resolve via SDK, never hard-code.
- macOS ARM64.
- SDK already pinned: `@earendil-works/pi-coding-agent@0.84.1` (exact) in package.json + package-lock.json, installed. **Do not upgrade/modify global pi.** Use this matched SDK's real signatures (dist/index.d.ts + docs/sdk.md + examples/sdk/ are authoritative; also at /opt/homebrew/lib/node_modules/@earendil-works/pi-coding-agent/docs and /examples).

## The deliverable
A working dashboard on the same machine as Pi letting the user: choose a project; create/resume a native Pi session; stream assistant text, thinking, tool activity; send/steer/queue follow-up/stop; choose model, thinking level, read-only/full tools; usable from desktop + mobile; reachable privately via Tailscale Serve. Browser is ONLY a control surface — Pi stays the agent and source of truth (models, auth, settings, tools, resources, sessions).

## Hard requirements (build to these exactly)

### Stack
Node >=22.19 (use 22.22.3). npm + committed lockfile. Strict TypeScript + native ESM. Express 5. Zod runtime validation. React + Vite. Native EventSource/SSE. `react-markdown` + `remark-gfm` (NO raw HTML, NO dangerouslySetInnerHTML; explicit URL policy: only http/https/mailto, reject executable/unknown schemes, disable remote images by default). Vitest, Supertest, Playwright Chromium (install only Chromium browser).

### Structure
- Small typed Pi adapter interface, replaceable by a deterministic fake in tests (default tests must NEVER send a paid model request).
- Separate: server, shared browser-safe protocol types (Zod), UI code.
- `npm run dev` (Vite proxy for `/api`, same-origin), `npm run typecheck`, `npm test`, `npm run test:e2e`, `npm run build`, `npm start`.
- `npm start`: compiled server, serve built frontend + API from one production process, bind literal host `127.0.0.1`, default TCP port `4783`. Validate `PORT` override 1024–65535. Print exact local URL. Fail clearly on EADDRINUSE. No HOST override that widens exposure.

### Server / API (Zod-validated, consistent JSON error shape, no prod stack traces, small request-body limits)
- GET /api/health
- GET /api/bootstrap (non-secret app/Pi status + recent workspace hints)
- POST /api/workspaces/open { path } → opaque workspaceId + trust/resource diagnostics + authenticated models + session summaries
- GET /api/workspaces/:id/sessions
- POST /api/chats { workspaceId } and POST /api/chats/resume { opaque sessionId }
- GET /api/chats/:id (full snapshot)
- GET /api/chats/:id/events (SSE)
- POST /api/chats/:id/messages { normal | steer | followUp }
- POST /api/chats/:id/abort
- PATCH /api/chats/:id/config
- rename, compact, extension-dialog response, dispose routes.

SSE: `text/event-stream`, `no-cache, no-transform`, keep-alive, `X-Accel-Buffering: no`, disable compression, flush events, ~20s heartbeat, monotonic event IDs, bounded recent-event buffer, full snapshot on initial connect, replay from Last-Event-ID else resnapshot, reconcile by stable item IDs (no duplicates on reconnect), clean up on close. UI shows Connected/Reconnecting/Disconnected. Bound tool output (concise arg summary, running/success/error, truncated preview, only reasonably sized safe results).

### Pi integration (SDK 0.84.1)
- One `createAgentSession` + `SessionManager` per live web chat. Use `createAgentSessionRuntime` ONLY if in-place new/resume/fork replacement is required; if used, follow documented unsubscribe→dispose→rebind→resubscribe pattern.
- Per live chat: persistent Pi session for canonical cwd (create or resume via SessionManager); restore cwd/name/model/thinking/active branch/messages/compaction via SessionManager; show only active branch/path. Load user's normal settings, AGENTS.md/CLAUDE.md, skills, prompt templates, extensions, custom models, tools via DefaultResourceLoader. Respect existing project-trust decisions; never silently approve. List models from Pi (ModelRuntime), never hard-coded; if none, tell user to run `pi` + `/login` locally (no browser credential form).
- Default new browser chats: real read-only tools (`createReadOnlyTools`); allow Full (createCodingTools incl. extension tools) while idle. Change actual active tool array through documented public API; if SDK only applies at construction, dispose idle instance and reopen same session exactly once with new tool set. Never cosmetic toggle. Document that read-only is a model-tool allowlist, not an OS sandbox.
- Support model/thinking changes while idle, rename, compact, stats, prompt, steer, follow-up, abort, queue clearing when supported, clean disposal.

### Session ownership / reconciliation
- Maintain `chatId -> live Pi session` and `sessionFile -> chatId`. Never two live AgentSession instances on same file in this process; second browser attaches to existing live chat or gets clear conflict. Document that the same native session must not run concurrently from another dashboard process/terminal.
- Stable IDs. During live run, in-memory normalized stream is authoritative (don't re-append session JSONL each turn). After resume/restart, rebuild snapshot via `SessionManager.buildContextEntries()` (active branch), not flattening all entries. Use Pi entry/message/tool-call IDs for merge; never dedupe by fuzzy text/timestamps. Per-chat generation/run ID to ignore stale events from disposed/switched sessions. Server restart may forget live web IDs but every saved Pi session must appear and resume.

### Run lifecycle
- Subscribe/normalize: message start/update/end + text/thinking deltas; tool execution start/update/end; queue changes; compaction + automatic retry; extension errors; whole-session-level run settled. Do NOT mark complete at message_end or ordinary agent_end. Use `session.prompt()` promise as primary completion signal (resolves after full accepted run incl. retries), then confirm agent idle + both queues empty. Do not invent an `agent_settled` event if types don't expose it.
- Idle send: prompt API. While busy: Steer after current turn's tool calls before next model call; Follow-up waits until otherwise finished. Use SDK's steer/followUp or prompt({streamingBehavior}). Stop aborts Pi, clears queued messages when supported, stays Stopping until run settles. Use prompt preflight (preflightResult) so HTTP returns 202 once started/queued; stream separately.

### Extensions / slash commands
- Bind extensions via SDK non-TUI/RPC UI context. Bridge select/confirm/single-line/multiline editor/notifications/status to browser dialogs/events. Match replies by request ID; cancel on disposal; never auto-confirm security questions. For unsupported TUI-only custom UI, return documented safe fallback + notice.
- Discover extension commands, prompt templates, skills; expose `/` autocomplete menu; send via Pi's normal prompt expansion. Implement New, Resume, Rename, Compact, model, thinking, tools as web actions (don't fake TUI-only commands).

### UI
- Desktop: persistent 260–300px sidebar (New chat, current workspace, searchable recent sessions); main column with compact project/model/thinking/tool controls, conversation, bottom composer.
- Mobile <820px: sidebar = accessible drawer with scrim, labelled menu button, Escape handling, sane focus; chat full width, controls wrap, touch targets comfortable, composer respects `env(safe-area-inset-bottom)`. Verify down to 320px and ~390×844. Nothing depends on hover.
- Conversation: user/assistant messages, collapsible thinking, compact collapsible tool activity, queue state, retry/compaction notices, actionable errors. Batch streaming updates (not full re-render per token). Completed assistant messages render as GFM via no-raw-HTML renderer + URL policy; streaming/model/tool/path content escaped/untrusted. External links `noopener noreferrer`; code/tables scroll in own containers. Autoscroll only within ~96px of bottom, else "Jump to latest".
- Composer: growing multiline input + persisted draft; desktop Enter send / Shift+Enter newline; mobile explicit Send button; Send→Stop while active; Steer/Follow-up + queued count while active; disable model/thinking/tool changes while busy.
- Polished states: no workspace, no sessions, no authenticated model, missing/moved project, SDK init failure, reconnecting/disconnected SSE, prompt rejection, run error. Semantic HTML, visible focus, accessible dialogs/drawer, light/dark system themes, reduced-motion support. Conversation is the product — no decorative dashboard cards.

### Security
- Bind only 127.0.0.1. No CORS. Random per-process same-origin CSRF token in bootstrap, required in custom header on every mutation; reject cross-site Origin/Sec-Fetch-Site. Allow only loopback Host + explicitly configured Tailscale Serve hostnames; reject other Host/forwarded host. Derive effective origin safely, trusting forwarded host/protocol headers only when immediate proxy connection is from loopback. Test allowed+rejected hosts and both valid origins.
- `WORKSPACE_ROOTS` (platform path-delimited), default home dir. Canonicalize with realpath, require existing dirs, filesystem-aware descendant checks (not string-prefix). Document adding /Volumes/mounted disks. Validate opaque session IDs against fresh Pi listing + configured session roots; block traversal + symlink escapes.
- Never return/log API keys, OAuth tokens, auth headers, auth-file contents, raw env, private keys, .env, arbitrary files. No direct shell-exec endpoints (coding actions go through Pi tools). Helmet or explicit CSP, no CDN assets, `Referrer-Policy: no-referrer`. Escape every non-Markdown display field, bound every display payload.
- Document prominently: Pi has no built-in sandbox; runs with host-user permissions. Tailscale controls network access, does not sandbox Pi. Optionally support ALLOWED_TAILSCALE_USERS vs Tailscale-User-Login header for remote requests (trustworthy only because backend stays localhost behind Serve). No public hosting/telemetry/analytics/public-share/Funnel.

### Tailscale (do NOT run tailscale commands automatically)
After localhost works, document:
`tailscale serve --bg http://127.0.0.1:4783` (substitute PORT if changed) and `tailscale serve status`. Explain private HTTPS tailnet URL, both devices in tailnet, ACLs/grants restrict to owner, no Funnel. `--bg` persists Serve config across restarts but doesn't start Node app.

### Autostart (ask once, do not install without confirmation)
At the end ask EXACTLY: "The dashboard currently runs when `npm start` is active. Do you want me to install an OS-native user service so it starts automatically and restarts after a crash?" Do not install without explicit yes. If yes: macOS user LaunchAgent under ~/Library/LaunchAgents/ (RunAtLoad, KeepAlive/restart-on-failure, absolute cwd + executable paths); Linux systemd --user; Windows per-user Task Scheduler. Keep 127.0.0.1 binding. Execute absolute node + compiled server entry directly (no npm/version-manager/interactive PATH). Don't copy secrets into service; check whether Pi auth depends on shell-only env, if so explain + ask user to use Pi stored /login auth. Logs to app-local/user-state dir, bounded rotation. Verify service by restarting + /api/health + same non-secret model availability. Provide exact status/stop/restart/disable/uninstall commands. Leave manual `npm start` working. If declined: no machine-level changes, document manual start + optional setup.

### Testing (no model tokens)
Deterministic fake adapter. Tests cover: workspace-root containment (symlinks + path-prefix traps), opaque session validation, single session ownership, active-branch restoration, event normalization, bounded tool previews, streamed/resumed reconciliation without duplicates, stale-event rejection, queue/abort/settled, SSE reconnect/replay/resnapshot, extension dialog round trips, local + Tailscale-proxied CSRF/origin checks, malicious Markdown/link schemes, request limits, secret redaction. Playwright (Chromium only): desktop new/send/stream/tool/stop, resume, mobile drawer/composer/stream, reconnect recovery, basic keyboard focus. Default tests never send paid model request. Opt-in real-Pi smoke checklist/script only, never run by default.

### Out of scope (do NOT build)
Profiles, voice/transcription, /btw, side agents, browser editing of Pi auth/settings/trust/packages/resources, remote filesystem browser/editor, direct provider APIs, alternative database, full session tree/fork UI, public/cloud deployment, telemetry.

## Definition of done (do not hand off until all pass)
1. strict typecheck, tests, Playwright, production build pass
2. production app starts on 127.0.0.1:4783, prints URL, fails clearly on port occupied, /api/health works
3. desktop + mobile layouts manually checked
4. native Pi sessions list/create/resume/survive server restart
5. stream, tools, steer, follow-up, stop, retry/compaction, settled, extension dialogs work with fake adapter
6. reconnect no duplicates; never two live writers for one session file
7. built assets + sampled API responses contain no credentials/raw env
8. README documents install/dev/test/build/start, architecture, Pi paths/state, trust, no-sandbox risk, troubleshooting, Tailscale Serve, optional OS-native autostart, intentionally omitted features

## Final report must include
Local URL, exact restart command, Tailscale Serve command, architecture summary, files created, checks passed, any real limitation caused by installed Pi SDK version, and the one explicit autostart question.

Work in `/Users/madearga/firstmate/pi-web-ui`. The firstmate repo root is off-limits for writing except this pi-web-ui directory. Node is at /opt/homebrew/bin/node (v22.22.3). Use npm --prefix or subshells; the shell is guarded against persistent `cd`.
