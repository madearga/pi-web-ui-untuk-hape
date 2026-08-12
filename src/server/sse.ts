/**
 * Server-Sent Events helpers.
 *
 * text/event-stream, no-cache, no-transform, keep-alive, X-Accel-Buffering: no,
 * compression disabled, flushed writes, ~20s heartbeat, monotonic event IDs,
 * bounded recent-event buffer, full snapshot on initial connect, replay from
 * Last-Event-ID else resnapshot.
 */
import type { Response } from "express";
import type { ChatEvent } from "../shared/protocol.js";

const BUFFER_SIZE = 200;
const HEARTBEAT_MS = 20_000;

export class SSEConnection {
  private res: Response;
  private seq = 0;
  private buffer: Array<{ id: number; event: ChatEvent }> = [];
  private heartbeat: ReturnType<typeof setInterval> | null = null;
  private closed = false;

  constructor(res: Response) {
    this.res = res;
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache, no-transform");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    res.setHeader("X-Content-Type-Options", "nosniff");
    (res as unknown as { flushHeaders?: () => void }).flushHeaders?.();
    this.heartbeat = setInterval(() => {
      if (this.closed) return;
      this.res.write(": ping\n\n");
      (this.res as unknown as { flush?: () => void }).flush?.();
    }, HEARTBEAT_MS);
    res.on("close", () => this.close());
  }

  /** Send a full snapshot event. */
  sendSnapshot(chat: unknown) {
    this.write({ type: "snapshot", chat } as ChatEvent);
  }

  /** Replay buffered events after the given Last-Event-ID. */
  replayAfter(lastEventId: number) {
    for (const { id, event } of this.buffer) {
      if (id > lastEventId) this.write(event);
    }
  }

  private write(event: ChatEvent) {
    if (this.closed) return;
    const id = ++this.seq;
    this.buffer.push({ id, event });
    if (this.buffer.length > BUFFER_SIZE) this.buffer.shift();
    const payload = `id: ${id}\nevent: ${event.type}\ndata: ${JSON.stringify(event)}\n\n`;
    this.res.write(payload);
    (this.res as unknown as { flush?: () => void }).flush?.();
  }

  /** Subscribe to a chat event source. Returns unsubscribe. */
  attach(subscribe: (listener: (e: ChatEvent) => void) => () => void) {
    const unsub = subscribe((event) => this.write(event));
    this.res.on("close", () => unsub());
  }

  close() {
    if (this.closed) return;
    this.closed = true;
    if (this.heartbeat) clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}
