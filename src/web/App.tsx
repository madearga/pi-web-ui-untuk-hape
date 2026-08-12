import { useCallback, useEffect, useRef, useState } from "react";
import type { Bootstrap, ChatEvent, ChatState, SessionSummary, WorkspaceInfo } from "../shared/protocol";
import { api, setCsrfToken } from "./api";
import { ChatEventSource, type ConnectionState } from "./sse";
import { applyEvent } from "./reducer";
import { Sidebar } from "./components/Sidebar";
import { Controls } from "./components/Controls";
import { MessageList } from "./components/MessageList";
import { Composer } from "./components/Composer";

interface PendingDialog {
  requestId: string;
  kind: string;
  title: string;
  message: string;
  options?: string[];
}

export function App() {
  const [bootstrap, setBootstrap] = useState<Bootstrap | null>(null);
  const [workspace, setWorkspace] = useState<WorkspaceInfo | null>(null);
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [chat, setChat] = useState<ChatState | null>(null);
  const [connState, setConnState] = useState<ConnectionState>("disconnected");
  const [mobileOpen, setMobileOpen] = useState(false);
  const [pathInput, setPathInput] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [dialog, setDialog] = useState<PendingDialog | null>(null);
  const [notice, setNotice] = useState<{ message: string; level: string } | null>(null);
  const esRef = useRef<ChatEventSource | null>(null);
  const chatIdRef = useRef<string | null>(null);

  const closeSse = useCallback(() => {
    esRef.current?.close();
    esRef.current = null;
  }, []);

  const openSse = useCallback((chatId: string) => {
    closeSse();
    chatIdRef.current = chatId;
    const es = new ChatEventSource(
      chatId,
      (event: ChatEvent) => {
        if (event.type === "extension_dialog") {
          setDialog({ requestId: event.requestId, kind: event.kind, title: event.title, message: event.message, options: event.options });
          return;
        }
        if (event.type === "notification") {
          setNotice({ message: event.message, level: event.level });
          return;
        }
        setChat((prev) => (prev ? applyEvent(prev, event) : prev));
      },
      setConnState,
    );
    esRef.current = es;
  }, [closeSse]);

  useEffect(() => {
    api
      .bootstrap()
      .then((b) => {
        setCsrfToken(b.csrfToken);
        setBootstrap(b);
      })
      .catch((e) => setError(e.message));
    return () => closeSse();
  }, [closeSse]);

  const openWorkspace = async () => {
    setError(null);
    try {
      const ws = await api.openWorkspace(pathInput.trim());
      setWorkspace(ws);
      setSessions(ws.sessions);
      setPathInput("");
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const approveTrust = async () => {
    if (!workspace) return;
    try {
      await api.setWorkspaceTrust(workspace.id, true);
      const ws = await api.openWorkspace(workspace.path);
      setWorkspace(ws);
      setSessions(ws.sessions);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const newChat = async () => {
    if (!workspace) return;
    setError(null);
    try {
      const state = await api.createChat(workspace.id);
      setChat(state);
      openSse(state.id);
      setSessions(await (await api.listSessions(workspace.id)).sessions);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const resume = async (sessionId: string) => {
    if (!workspace) return;
    setError(null);
    try {
      const state = await api.resumeChat(workspace.id, sessionId);
      setChat(state);
      openSse(state.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const send = async (text: string, mode: "normal" | "steer" | "followUp") => {
    if (!chat) return;
    setError(null);
    try {
      await api.sendMessage(chat.id, text, mode);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const stop = async () => {
    if (!chat) return;
    try {
      await api.abort(chat.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const patchConfig = async (patch: { model?: { provider: string; id: string }; thinkingLevel?: string; tools?: "readonly" | "full" }) => {
    if (!chat) return;
    try {
      const state = await api.patchConfig(chat.id, patch);
      setChat(state);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const compact = async () => {
    if (!chat) return;
    try {
      await api.compact(chat.id);
    } catch (e) {
      setError((e as Error).message);
    }
  };

  const respondDialog = async (value: string | boolean | null) => {
    if (!chat || !dialog) return;
    try {
      await api.extensionDialog(chat.id, dialog.requestId, value);
    } catch (e) {
      setError((e as Error).message);
    }
    setDialog(null);
  };

  const noAuth = bootstrap && bootstrap.pi.authenticatedModels.length === 0;

  return (
    <div className="app">
      <button type="button" className="menu-btn" onClick={() => setMobileOpen(true)} aria-label="Open menu">
        ☰
      </button>
      <Sidebar
        workspace={workspace}
        sessions={sessions}
        activeSessionId={chat?.sessionId ?? null}
        onNewChat={newChat}
        onResume={resume}
        onClose={() => setMobileOpen(false)}
        mobileOpen={mobileOpen}
      />
      <main className="main">
        {!workspace ? (
          <div className="welcome">
            <h1>pi-web-ui</h1>
            <p>Local, private control surface for the Pi coding agent.</p>
            {noAuth && (
              <div className="notice warn">
                No authenticated model found. Run <code>pi</code> and <code>/login</code> locally to authenticate, then reload.
              </div>
            )}
            <form
              onSubmit={(e) => {
                e.preventDefault();
                openWorkspace();
              }}
            >
              <input
                type="text"
                value={pathInput}
                onChange={(e) => setPathInput(e.target.value)}
                placeholder="Absolute path to a project (e.g. /Users/you/project)"
                aria-label="Workspace path"
              />
              <button type="submit" className="btn primary" disabled={!pathInput.trim()}>
                Open workspace
              </button>
            </form>
            {bootstrap && bootstrap.app.workspaceRoots.length > 0 && (
              <p className="hint">Allowed roots: {bootstrap.app.workspaceRoots.join(", ")}</p>
            )}
          </div>
        ) : workspace.trust.hasTrustResources && !workspace.trust.trusted ? (
          <div className="welcome">
            <h2>Project trust required</h2>
            <p>This project has trust-requiring resources (.pi or .agents/skills). Approve to load them.</p>
            <div className="row">
              <button type="button" className="btn primary" onClick={approveTrust}>
                Approve trust
              </button>
            </div>
          </div>
        ) : !chat ? (
          <div className="welcome">
            <h2>{workspace.name}</h2>
            <p>Choose a session or start a new chat.</p>
            <div className="row">
              <button type="button" className="btn primary" onClick={newChat}>
                + New chat
              </button>
            </div>
            {sessions.length > 0 && (
              <div className="recent">
                <h3>Recent sessions</h3>
                {sessions.slice(0, 10).map((s) => (
                  <button key={s.id} type="button" className="session-item" onClick={() => resume(s.id)}>
                    <span className="session-title">{s.name || s.firstMessage || "Untitled"}</span>
                  </button>
                ))}
              </div>
            )}
          </div>
        ) : (
          <div className="chat">
            <header className="chat-head">
              <div className="chat-title">
                <span className="chat-name">{chat.name}</span>
                <span className={`conn conn-${connState}`}>{connState}</span>
              </div>
              <div className="chat-actions">
                <button type="button" className="btn" onClick={compact} disabled={chat.status !== "idle"}>
                  Compact
                </button>
              </div>
            </header>
            <Controls
              chat={chat}
              models={workspace.models}
              onModel={(provider, id) => patchConfig({ model: { provider, id } })}
              onThinking={(level) => patchConfig({ thinkingLevel: level })}
              onTools={(tools) => patchConfig({ tools })}
            />
            <MessageList chat={chat} />
            <Composer chat={chat} onSend={send} onStop={stop} />
          </div>
        )}
        {error && (
          <div className="toast error" role="alert">
            {error}
            <button type="button" onClick={() => setError(null)} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}
        {notice && (
          <div className={`toast ${notice.level}`} role="status">
            {notice.message}
            <button type="button" onClick={() => setNotice(null)} aria-label="Dismiss">
              ✕
            </button>
          </div>
        )}
      </main>

      {dialog && (
        <div className="dialog-backdrop" role="dialog" aria-modal="true" aria-label={dialog.title}>
          <div className="dialog">
            <h3>{dialog.title}</h3>
            {dialog.message && <p>{dialog.message}</p>}
            {dialog.kind === "select" && dialog.options ? (
              <div className="dialog-options">
                {dialog.options.map((o) => (
                  <button key={o} type="button" className="btn" onClick={() => respondDialog(o)}>
                    {o}
                  </button>
                ))}
              </div>
            ) : dialog.kind === "confirm" ? (
              <div className="row">
                <button type="button" className="btn primary" onClick={() => respondDialog(true)}>
                  Confirm
                </button>
                <button type="button" className="btn" onClick={() => respondDialog(false)}>
                  Cancel
                </button>
              </div>
            ) : (
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const v = (e.currentTarget.elements.namedItem("dlg-input") as HTMLInputElement).value;
                  respondDialog(v);
                }}
              >
                <input name="dlg-input" autoFocus placeholder={dialog.message} />
                <button type="submit" className="btn primary">
                  OK
                </button>
              </form>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
