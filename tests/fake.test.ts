import { describe, expect, it } from "vitest";
import { FakeAdapter } from "../src/server/adapter/fake";
import type { ChatEvent } from "../src/shared/protocol";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

describe("FakeAdapter vertical slice", () => {
  it("open -> create -> send -> stream -> settle -> reconnect -> resume", async () => {
    const adapter = new FakeAdapter({ delayMs: 1 });

    const ws = await adapter.openWorkspace("/tmp/fake-project");
    expect(ws.id).toBeTruthy();
    expect(ws.models.length).toBeGreaterThan(0);

    const created = await adapter.createChat(ws.id);
    expect(created.state.messages).toHaveLength(0);

    const events: ChatEvent[] = [];
    const unsub = adapter.subscribe(created.chatId, (e) => events.push(e));

    const result = await adapter.sendMessage(created.chatId, "hello", "normal");
    expect(result.accepted).toBe(true);

    // Wait for the stream to settle.
    await sleep(150);

    const state = await adapter.getChat(created.chatId);
    expect(state.status).toBe("idle");
    expect(state.messages.length).toBeGreaterThanOrEqual(2); // user + assistant
    const assistant = state.messages.find((m) => m.role === "assistant");
    expect(assistant).toBeTruthy();
    expect(assistant!.text).toContain("deterministic fake response");
    expect(assistant!.toolCalls.length).toBeGreaterThan(0);

    // Events observed: agent_start, message_start, tool_start/end, message_end, agent_settled, status_change
    expect(events.some((e) => e.type === "agent_start")).toBe(true);
    expect(events.some((e) => e.type === "agent_settled")).toBe(true);
    expect(events.some((e) => e.type === "tool_start")).toBe(true);
    expect(events.some((e) => e.type === "tool_end")).toBe(true);

    unsub();

    // Reconnect: subscribe again and get a snapshot.
    const events2: ChatEvent[] = [];
    const unsub2 = adapter.subscribe(created.chatId, (e) => events2.push(e));
    const snap = await adapter.getChat(created.chatId);
    expect(snap.messages.length).toBe(state.messages.length);
    unsub2();

    // Resume: open the same session again, history preserved.
    const resumed = await adapter.resumeChat(ws.id, created.state.sessionId);
    expect(resumed.state.messages.length).toBe(state.messages.length);
    expect(resumed.state.messages.find((m) => m.role === "assistant")!.text).toContain("deterministic");

    await adapter.dispose(created.chatId);
    await adapter.dispose(resumed.chatId);
  });

  it("queues steer/follow-up while busy", async () => {
    const adapter = new FakeAdapter({ delayMs: 1 });
    const ws = await adapter.openWorkspace("/tmp/fake-project");
    const chat = await adapter.createChat(ws.id);
    await adapter.sendMessage(chat.chatId, "first", "normal");
    // Immediately queue while streaming.
    await adapter.sendMessage(chat.chatId, "steer me", "steer");
    await adapter.sendMessage(chat.chatId, "follow me", "followUp");
    await sleep(150);
    const state = await adapter.getChat(chat.chatId);
    expect(state.queue.steering).toContain("steer me");
    expect(state.queue.followUp).toContain("follow me");
    await adapter.dispose(chat.chatId);
  });
});
