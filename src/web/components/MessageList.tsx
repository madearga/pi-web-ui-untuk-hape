import { useEffect, useRef, useState } from "react";
import type { ChatMessage, ChatState } from "../../shared/protocol";
import { Markdown } from "./Markdown";

function ThinkingBlock({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  if (!text) return null;
  return (
    <div className="thinking">
      <button type="button" className="thinking-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "Hide thinking" : "Show thinking"}
      </button>
      {open && <pre className="thinking-body">{text}</pre>}
    </div>
  );
}

function ToolActivity({ toolCalls }: { toolCalls: ChatMessage & { role: "assistant" } }) {
  const [open, setOpen] = useState(false);
  if (toolCalls.toolCalls.length === 0) return null;
  return (
    <div className="tools">
      <button type="button" className="tools-toggle" onClick={() => setOpen((o) => !o)} aria-expanded={open}>
        {open ? "Hide" : "Show"} tool activity ({toolCalls.toolCalls.length})
      </button>
      {open && (
        <div className="tools-list">
          {toolCalls.toolCalls.map((t) => (
            <div key={t.id} className={`tool tool-${t.status}`}>
              <div className="tool-head">
                <span className="tool-name">{t.name}</span>
                <span className="tool-status">{t.status}</span>
              </div>
              {t.argsSummary && <code className="tool-args">{t.argsSummary}</code>}
              {t.preview && <pre className="tool-preview">{t.preview}</pre>}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function AssistantMessage({ msg }: { msg: ChatMessage & { role: "assistant" } }) {
  return (
    <div className="msg assistant">
      <ThinkingBlock text={msg.thinking} />
      <ToolActivity toolCalls={msg} />
      {msg.status === "streaming" && msg.text === "" && msg.thinking === "" && msg.toolCalls.length === 0 ? (
        <div className="typing">…</div>
      ) : (
        <Markdown text={msg.text} />
      )}
      {msg.status === "error" && msg.error && <div className="msg-error">{msg.error}</div>}
    </div>
  );
}

export function MessageList({ chat }: { chat: ChatState }) {
  const scrollRef = useRef<HTMLDivElement>(null);
  const [showJump, setShowJump] = useState(false);

  const nearBottom = () => {
    const el = scrollRef.current;
    if (!el) return true;
    return el.scrollHeight - el.scrollTop - el.clientHeight < 96;
  };

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const onScroll = () => setShowJump(!nearBottom());
    el.addEventListener("scroll", onScroll);
    return () => el.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (nearBottom()) {
      const el = scrollRef.current;
      if (el) el.scrollTop = el.scrollHeight;
    }
  }, [chat.messages, chat.status]);

  const jumpToLatest = () => {
    const el = scrollRef.current;
    if (el) el.scrollTo({ top: el.scrollHeight, behavior: "smooth" });
  };

  return (
    <div className="messages-wrap">
      <div className="messages" ref={scrollRef} role="log" aria-live="polite">
        {chat.messages.length === 0 && (
          <div className="empty-state">No messages yet. Send a message to start.</div>
        )}
        {chat.messages.map((m) =>
          m.role === "user" ? (
            <div key={m.id} className="msg user">
              <div className="user-text">{m.text}</div>
            </div>
          ) : m.role === "assistant" ? (
            <AssistantMessage key={m.id} msg={m} />
          ) : null,
        )}
        {chat.queue.steering.length > 0 && (
          <div className="queue-notice">Steering queued: {chat.queue.steering.length}</div>
        )}
        {chat.queue.followUp.length > 0 && (
          <div className="queue-notice">Follow-up queued: {chat.queue.followUp.length}</div>
        )}
        {chat.status === "compacting" && <div className="queue-notice">Compacting context…</div>}
        {chat.error && <div className="msg-error">{chat.error}</div>}
      </div>
      {showJump && (
        <button type="button" className="jump-latest" onClick={jumpToLatest}>
          Jump to latest ↓
        </button>
      )}
    </div>
  );
}
