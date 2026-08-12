import { useEffect, useRef, useState } from "react";
import type { ChatState } from "../../shared/protocol";

const DRAFT_KEY = "pi-web-ui:draft";

export function Composer({
  chat,
  onSend,
  onStop,
}: {
  chat: ChatState;
  onSend: (text: string, mode: "normal" | "steer" | "followUp") => void;
  onStop: () => void;
}) {
  const [draft, setDraft] = useState(() => localStorage.getItem(DRAFT_KEY) ?? "");
  const taRef = useRef<HTMLTextAreaElement>(null);
  const busy = chat.status === "streaming" || chat.status === "stopping" || chat.status === "compacting";

  useEffect(() => {
    localStorage.setItem(DRAFT_KEY, draft);
  }, [draft]);

  useEffect(() => {
    const ta = taRef.current;
    if (!ta) return;
    ta.style.height = "auto";
    ta.style.height = Math.min(ta.scrollHeight, 200) + "px";
  }, [draft]);

  const submit = (mode: "normal" | "steer" | "followUp") => {
    const text = draft.trim();
    if (!text) return;
    onSend(text, mode);
    setDraft("");
  };

  const onKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      submit("normal");
    }
  };

  return (
    <div className="composer">
      <textarea
        ref={taRef}
        value={draft}
        onChange={(e) => setDraft(e.target.value)}
        onKeyDown={onKeyDown}
        placeholder="Message Pi… (Enter to send, Shift+Enter for newline)"
        rows={1}
        aria-label="Message"
      />
      <div className="composer-actions">
        {busy ? (
          <>
            <button type="button" className="btn" onClick={onStop}>
              Stop
            </button>
            <button type="button" className="btn" onClick={() => submit("steer")} disabled={!draft.trim()}>
              Steer
            </button>
            <button type="button" className="btn" onClick={() => submit("followUp")} disabled={!draft.trim()}>
              Follow-up
            </button>
            {chat.queue.steering.length + chat.queue.followUp.length > 0 && (
              <span className="queued-count">queued: {chat.queue.steering.length + chat.queue.followUp.length}</span>
            )}
          </>
        ) : (
          <button type="button" className="btn primary" onClick={() => submit("normal")} disabled={!draft.trim()}>
            Send
          </button>
        )}
      </div>
    </div>
  );
}
