import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "e2e",
  timeout: 30_000,
  retries: 0,
  use: {
    baseURL: "http://127.0.0.1:4783",
    headless: true,
  },
  webServer: {
    command: "PI_WEB_UI_ADAPTER=fake PORT=4783 node dist-server/server/index.js",
    url: "http://127.0.0.1:4783/api/health",
    reuseExistingServer: true,
    timeout: 30_000,
  },
  projects: [
    {
      name: "chromium",
      use: { browserName: "chromium" },
    },
  ],
});
