/**
 * Native EventSource SSE client. EventSource auto-reconnects and sends
 * Last-Event-ID, so the server replays buffered events (no duplicates).
 */
import type { ChatEvent } from "../shared/protocol";

export type ConnectionState = "connecting" | "connected" | "reconnecting" | "disconnected";

export class ChatEventSource {
  private es: EventSource | null = null;
  private chatId: string;
  private onEvent: (event: ChatEvent) => void;
  private onState: (state: ConnectionState) => void;
  private manualClose = false;

  constructor(chatId: string, onEvent: (event: ChatEvent) => void, onState: (state: ConnectionState) => void) {
    this.chatId = chatId;
    this.onEvent = onEvent;
    this.onState = onState;
    this.connect();
  }

  private connect() {
    this.manualClose = false;
    this.onState("connecting");
    const es = new EventSource(`/api/chats/${this.chatId}/events`);
    this.es = es;

    es.onopen = () => {
      if (!this.manualClose) this.onState("connected");
    };
    es.onerror = () => {
      if (this.manualClose) return;
      // EventSource auto-reconnects; report state.
      this.onState(es.readyState === EventSource.CONNECTING ? "reconnecting" : "disconnected");
    };
    es.onmessage = (e) => {
      try {
        this.onEvent(JSON.parse(e.data) as ChatEvent);
      } catch {
        /* ignore malformed */
      }
    };
    // Named event types arrive via addEventListener; also handle generic.
    const types = [
      "snapshot",
      "message_start",
      "message_update",
      "message_end",
      "tool_start",
      "tool_update",
      "tool_end",
      "queue_update",
      "status_change",
      "compaction_start",
      "compaction_end",
      "retry_start",
      "retry_end",
      "agent_start",
      "agent_settled",
      "error",
      "extension_dialog",
      "notification",
    ];
    for (const t of types) {
      es.addEventListener(t, (e) => {
        try {
          this.onEvent(JSON.parse((e as MessageEvent).data) as ChatEvent);
        } catch {
          /* ignore */
        }
      });
    }
  }

  close() {
    this.manualClose = true;
    this.es?.close();
    this.es = null;
    this.onState("disconnected");
  }
}
