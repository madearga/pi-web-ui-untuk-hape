import { afterAll, beforeAll, describe, expect, it } from "vitest";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import type { AddressInfo } from "node:net";
import request from "supertest";
import { createApp } from "../src/server/app";
import { FakeAdapter } from "../src/server/adapter/fake";
import type { Bootstrap } from "../src/shared/protocol";

let app: ReturnType<typeof createApp>;
let server: http.Server;
let port: number;
let csrf: string;
let adapter: FakeAdapter;
let root: string;

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "piwebui-api-"));
  for (const d of ["proj", "proj2", "sse-proj"]) fs.mkdirSync(path.join(root, d));
  adapter = new FakeAdapter({ delayMs: 1 });
  app = createApp({ adapter, port: 4783, workspaceRoots: [root] });
  server = app.listen(0, "127.0.0.1");
  await new Promise<void>((r) => server.once("listening", () => r()));
  port = (server.address() as AddressInfo).port;
  const boot = await request(app).get("/api/bootstrap");
  csrf = (boot.body as Bootstrap).csrfToken;
});

afterAll(async () => {
  server.close();
});

describe("API", () => {
  it("health works", async () => {
    const res = await request(app).get("/api/health");
    expect(res.status).toBe(200);
    expect(res.body.ok).toBe(true);
  });

  it("bootstrap returns csrf + pi status", async () => {
    const res = await request(app).get("/api/bootstrap");
    expect(res.status).toBe(200);
    expect(res.body.csrfToken).toBeTruthy();
    expect(res.body.pi.authenticatedModels.length).toBeGreaterThan(0);
  });

  it("rejects mutation without CSRF token", async () => {
    const res = await request(app).post("/api/workspaces/open").send({ path: path.join(root, "x") });
    expect(res.status).toBe(403);
  });

  it("rejects cross-origin mutation", async () => {
    const res = await request(app)
      .post("/api/workspaces/open")
      .set("x-csrf-token", csrf)
      .set("Origin", "https://evil.example")
      .send({ path: path.join(root, "x") });
    expect(res.status).toBe(403);
  });

  it("rejects disallowed Host", async () => {
    const res = await request(app).get("/api/health").set("Host", "evil.example");
    expect(res.status).toBe(403);
  });

  it("full flow: open -> create -> send -> get -> abort", async () => {
    const open = await request(app)
      .post("/api/workspaces/open")
      .set("x-csrf-token", csrf)
      .send({ path: path.join(root, "proj") });
    expect(open.status).toBe(200);
    const wsId = open.body.id;

    const create = await request(app)
      .post("/api/chats")
      .set("x-csrf-token", csrf)
      .send({ workspaceId: wsId });
    expect(create.status).toBe(201);
    const chatId = create.body.id;

    const send = await request(app)
      .post(`/api/chats/${chatId}/messages`)
      .set("x-csrf-token", csrf)
      .send({ text: "hello" });
    expect(send.status).toBe(202);

    // wait for settle
    await new Promise((r) => setTimeout(r, 150));

    const get = await request(app).get(`/api/chats/${chatId}`);
    expect(get.status).toBe(200);
    expect(get.body.messages.length).toBeGreaterThanOrEqual(2);

    const abort = await request(app).post(`/api/chats/${chatId}/abort`).set("x-csrf-token", csrf);
    expect(abort.status).toBe(200);

    const del = await request(app).delete(`/api/chats/${chatId}`).set("x-csrf-token", csrf);
    expect(del.status).toBe(200);
  });

  it("rejects empty message", async () => {
    const open = await request(app).post("/api/workspaces/open").set("x-csrf-token", csrf).send({ path: path.join(root, "proj2") });
    const create = await request(app).post("/api/chats").set("x-csrf-token", csrf).send({ workspaceId: open.body.id });
    const res = await request(app).post(`/api/chats/${create.body.id}/messages`).set("x-csrf-token", csrf).send({ text: "" });
    expect(res.status).toBe(400);
  });

  it("rejects workspace outside roots", async () => {
    const res = await request(app).post("/api/workspaces/open").set("x-csrf-token", csrf).send({ path: "/etc" });
    expect(res.status).toBe(400);
  });
});

describe("SSE", () => {
  it("streams events and settles", async () => {
    const open = await request(app).post("/api/workspaces/open").set("x-csrf-token", csrf).send({ path: path.join(root, "sse-proj") });
    const create = await request(app).post("/api/chats").set("x-csrf-token", csrf).send({ workspaceId: open.body.id });
    const chatId = create.body.id;

    // Open SSE connection.
    const ssePromise = new Promise<string>((resolve, reject) => {
      const req = http.get({ host: "127.0.0.1", port, path: `/api/chats/${chatId}/events` }, (res) => {
        let data = "";
        res.on("data", (c) => {
          data += c.toString();
          if (data.includes("agent_settled")) {
            res.destroy();
            resolve(data);
          }
        });
        res.on("error", reject);
      });
      req.on("error", reject);
    });

    // Send a message after a short delay so the SSE is connected.
    await new Promise((r) => setTimeout(r, 30));
    await request(app).post(`/api/chats/${chatId}/messages`).set("x-csrf-token", csrf).send({ text: "stream me" });

    const stream = await ssePromise;
    expect(stream).toContain("event: snapshot");
    expect(stream).toContain("event: agent_start");
    expect(stream).toContain("event: agent_settled");
    expect(stream).toContain("event: message_end");
  });
});
