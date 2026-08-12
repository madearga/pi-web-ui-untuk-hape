import { describe, expect, it } from "vitest";
import {
  apiErrorSchema,
  chatEventSchema,
  chatStateSchema,
  sendMessageSchema,
  workspaceOpenSchema,
} from "../src/shared/protocol";

describe("protocol schemas", () => {
  it("accepts a valid workspace open", () => {
    expect(workspaceOpenSchema.parse({ path: "/tmp/x" })).toEqual({ path: "/tmp/x" });
  });

  it("rejects empty workspace path", () => {
    expect(workspaceOpenSchema.safeParse({ path: "" }).success).toBe(false);
  });

  it("validates send message with default mode", () => {
    expect(sendMessageSchema.parse({ text: "hi" }).mode).toBe("normal");
    expect(sendMessageSchema.parse({ text: "hi", mode: "steer" }).mode).toBe("steer");
  });

  it("rejects empty message text", () => {
    expect(sendMessageSchema.safeParse({ text: "" }).success).toBe(false);
  });

  it("validates a chat state", () => {
    const state = {
      id: "c1",
      workspaceId: "w1",
      sessionId: "s1",
      cwd: "/tmp",
      name: "New chat",
      model: "fake/fake-model",
      thinkingLevel: "medium",
      tools: "readonly",
      activeToolNames: ["read"],
      status: "idle",
      generation: 0,
      messages: [],
      queue: { steering: [], followUp: [] },
    };
    expect(chatStateSchema.parse(state).id).toBe("c1");
  });

  it("validates chat events", () => {
    const ev = { type: "status_change", status: "streaming" };
    expect(chatEventSchema.parse(ev).type).toBe("status_change");
    const snap = { type: "snapshot", chat: { id: "c1", workspaceId: "w1", sessionId: "s1", cwd: "/tmp", name: "x", thinkingLevel: "medium", tools: "readonly", activeToolNames: [], status: "idle", generation: 0, messages: [], queue: { steering: [], followUp: [] } } };
    expect(chatEventSchema.parse(snap).type).toBe("snapshot");
  });

  it("validates error shape", () => {
    expect(apiErrorSchema.parse({ error: "error", message: "boom", status: 400 })).toBeTruthy();
  });
});
