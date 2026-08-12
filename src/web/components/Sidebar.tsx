import { useEffect, useRef, useState } from "react";
import type { SessionSummary, WorkspaceInfo } from "../../shared/protocol";

export function Sidebar({
  workspace,
  sessions,
  activeSessionId,
  onNewChat,
  onResume,
  onClose,
  mobileOpen,
}: {
  workspace: WorkspaceInfo | null;
  sessions: SessionSummary[];
  activeSessionId: string | null;
  onNewChat: () => void;
  onResume: (sessionId: string) => void;
  onClose: () => void;
  mobileOpen: boolean;
}) {
  const [query, setQuery] = useState("");
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!mobileOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    document.addEventListener("keydown", onKey);
    ref.current?.querySelector<HTMLElement>("input")?.focus();
    return () => document.removeEventListener("keydown", onKey);
  }, [mobileOpen, onClose]);

  const filtered = sessions.filter((s) => {
    const q = query.toLowerCase();
    if (!q) return true;
    return (s.name ?? s.firstMessage).toLowerCase().includes(q) || s.firstMessage.toLowerCase().includes(q);
  });

  return (
    <>
      {mobileOpen && <div className="scrim" onClick={onClose} aria-hidden="true" />}
      <aside ref={ref} className={`sidebar ${mobileOpen ? "open" : ""}`} aria-label="Sessions">
        <div className="sidebar-head">
          <button type="button" className="btn primary" onClick={onNewChat}>
            + New chat
          </button>
          <button type="button" className="btn close-sidebar" onClick={onClose} aria-label="Close menu">
            ✕
          </button>
        </div>
        {workspace && (
          <div className="workspace-chip" title={workspace.path}>
            {workspace.name}
          </div>
        )}
        <input
          type="search"
          className="session-search"
          placeholder="Search sessions…"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          aria-label="Search sessions"
        />
        <nav className="session-list">
          {filtered.length === 0 && <div className="empty-state">No sessions yet.</div>}
          {filtered.map((s) => (
            <button
              key={s.id}
              type="button"
              className={`session-item ${s.id === activeSessionId ? "active" : ""}`}
              onClick={() => onResume(s.id)}
            >
              <span className="session-title">{s.name || s.firstMessage || "Untitled"}</span>
              <span className="session-meta">
                {s.messageCount} msgs · {new Date(s.modified).toLocaleDateString()}
              </span>
            </button>
          ))}
        </nav>
      </aside>
    </>
  );
}
