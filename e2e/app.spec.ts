import { test, expect } from "@playwright/test";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const wsDir = path.join(os.homedir(), "pi-web-ui-e2e-workspace");

test.beforeAll(() => {
  fs.mkdirSync(wsDir, { recursive: true });
});

test("open workspace, create chat, send, stream, settle", async ({ page }) => {
  await page.goto("/");

  // Open workspace
  await page.getByLabel("Workspace path").fill(wsDir);
  await page.getByRole("button", { name: "Open workspace" }).click();
  await expect(page.getByRole("heading", { name: "pi-web-ui-e2e-workspace" })).toBeVisible();

  // New chat
  await page.getByRole("button", { name: "+ New chat" }).first().click();
  await expect(page.getByLabel("Message")).toBeVisible();

  // Send a message
  await page.getByLabel("Message").fill("hello from e2e");
  await page.getByRole("button", { name: "Send" }).click();

  // Wait for the deterministic fake response to stream in.
  await expect(page.getByText("deterministic fake response")).toBeVisible({ timeout: 10_000 });

  // Connection should be connected.
  await expect(page.locator(".conn-connected")).toBeVisible();
});

for (const [w, h] of [
  [390, 844],
  [320, 700],
]) {
  test(`mobile drawer opens and closes at ${w}x${h}`, async ({ page }) => {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    await page.getByLabel("Open menu").click();
    await expect(page.locator(".sidebar.open")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.locator(".sidebar.open")).toHaveCount(0);
  });
}
