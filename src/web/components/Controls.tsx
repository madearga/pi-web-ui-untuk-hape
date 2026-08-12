import type { ChatState, ModelInfo } from "../../shared/protocol";

export function Controls({
  chat,
  models,
  onModel,
  onThinking,
  onTools,
}: {
  chat: ChatState;
  models: ModelInfo[];
  onModel: (provider: string, id: string) => void;
  onThinking: (level: string) => void;
  onTools: (mode: "readonly" | "full") => void;
}) {
  const busy = chat.status === "streaming" || chat.status === "stopping" || chat.status === "compacting";
  const current = chat.model ? chat.model.split("/") : [];
  const currentId = current[1] ?? "";

  return (
    <div className="controls">
      <label className="ctl">
        <span>Model</span>
        <select
          value={currentId}
          disabled={busy || models.length === 0}
          onChange={(e) => {
            const m = models.find((x) => x.id === e.target.value);
            if (m) onModel(m.provider, m.id);
          }}
        >
          {models.length === 0 && <option value="">No authenticated model</option>}
          {models.map((m) => (
            <option key={`${m.provider}/${m.id}`} value={m.id}>
              {m.label}
            </option>
          ))}
        </select>
      </label>

      <label className="ctl">
        <span>Thinking</span>
        <select
          value={chat.thinkingLevel}
          disabled={busy}
          onChange={(e) => onThinking(e.target.value)}
        >
          {["off", "low", "medium", "high"].map((l) => (
            <option key={l} value={l}>
              {l}
            </option>
          ))}
        </select>
      </label>

      <label className="ctl">
        <span>Tools</span>
        <select
          value={chat.tools}
          disabled={busy}
          onChange={(e) => onTools(e.target.value as "readonly" | "full")}
        >
          <option value="readonly">Read-only</option>
          <option value="full">Full</option>
        </select>
      </label>
    </div>
  );
}
