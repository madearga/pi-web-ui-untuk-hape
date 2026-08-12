# pi-web-ui — Implementation Checklist

Discovered environment (captain's Pi setup, verified):
- Current dir = `/Users/madearga/firstmate` (firstmate repo, unrelated files) → project lives in **`pi-web-ui/`** subdirectory.
- `pi` at `/opt/homebrew/bin/pi`, version **0.84.1**.
- Node **v22.22.3** (satisfies `>=22.19.0`); Node 24 not installed via fnm/system → use system 22.22.3.
- npm 10.9.8.
- `PI_CODING_AGENT_DIR`: unset. `PI_CODING_AGENT_SESSION_DIR`: unset.
- Platform: macOS Darwin 24.6.0, ARM64 (M1, T8103).

SDK compatibility target (authoritative):
- Pin **`@earendil-works/pi-coding-agent@0.84.1`** (--save-exact), engines node `>=22.19.0`, resolved on npm. Do not touch global pi.
- Real public exports (from dist/index.d.ts): `createAgentSession`, `createAgentSessionRuntime`, `AgentSessionRuntime`, `ModelRuntime`, `ModelRegistry`, `DefaultResourceLoader`, `getAgentDir`, `SessionManager`, `SettingsManager`, `createCodingTools`, `createReadOnlyTools`, `createReadTool/BashTool/EditTool/WriteTool/GrepTool/FindTool/LsTool`, `buildContextEntries`, `buildSessionContext`, `defineTool`.
- Session storage precedence: `--session-dir` > `PI_CODING_AGENT_SESSION_DIR` > settings `sessionDir` > default (agentDir/sessions). Agent dir default `~/.pi/agent` (getAgentDir resolves).
- `createAgentSession` options: `cwd`, `agentDir`, `model`, `thinkingLevel`, `modelRuntime`, `tools?: string[]`, `customTools`, `resourceLoader`, `sessionManager`, `settingsManager`.
- `SessionManager.create(cwd)`, `.inMemory()`, `.continueRecent(cwd)`, `.open(path)`, `.list(cwd)`, `.listAll(cwd)`. Session tree: `getEntries/getTree/getPath/getLeafEntry/getEntry/getChildren/getLabel/branch/createBranchedSession`.
- `SessionManager` exposes `buildContextEntries()`, `getSessionName()`, `getHeader()`.
- `SessionInfo`: `{ path, id, cwd, name?, parentSessionPath?, created, modified, messageCount, firstMessage, allMessagesText }`.
- AgentSession: `prompt(text, { streamingBehavior, preflightResult, expandPromptTemplates })`, `steer()`, `followUp()`, `subscribe()`, `sessionFile`, `sessionId`, `setModel()`, `setThinkingLevel()`, `cycleModel()`, `navigateTree()`, `compact()`, `abort()`, `dispose()`, `agent.state` (messages/model/tools/systemPrompt/streamingMessage), `agent.waitForIdle()`, `bindExtensions({})`, `isStreaming`, `messages`.
- Events: `message_update` (assistantMessageEvent `text_delta`/`thinking_delta`/etc), `tool_execution_start/update/end`, `message_start/end`, `agent_start/end`, `turn_start/end`, `queue_update`, `compaction_start/end`, `auto_retry_start/end`, `summarization_retry_*`, `extension_*`.
- `prompt()` resolves only after full accepted run (incl. retries). `preflightResult(true)` = accepted/queued. `createAgentSessionRuntime` only needed for in-place new/resume/fork replacement.
- Bundled docs: `docs/sdk.md`, `examples/sdk/` (13 examples). Use these as authoritative reference.

## Build order
1. [x] Discovery + version matching (this file)
2. [ ] Shared Zod protocol schemas + Pi adapter interface + deterministic fake adapter
3. [ ] Vertical slice with fake: open workspace → create chat → send → SSE stream → settle → reconnect → resume
4. [ ] Real matched Pi adapter (0.84.1) + remaining controls; keep UI/API tests on fake
5. [ ] Security (CSRF/Origin/Host, workspace roots, CSP, secret redaction), responsive polish, production service, README; full verification after every material fix

## Verification gate (Definition of Done)
- typecheck, vitest, supertest, Playwright e2e, `npm run build`, `npm start` on 127.0.0.1:4783 all pass
- native sessions list/create/resume/survive restart
- reconnect no duplicates; never two live writers per session file
- no credentials in build/assets/API samples
- desktop + mobile checked, README complete
