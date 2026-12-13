import { defineConfig } from "@playwright/test";

const rawPort = process.env.SWARM_PORT_BASE;
if (!rawPort) {
  throw new Error("SWARM_PORT_BASE is required to run Playwright on the agent port range");
}
const port = Number(rawPort);

export default defineConfig({
  testDir: "./e2e",
  timeout: 60_000,
  use: {
    baseURL: `http://127.0.0.1:${port}`,
    viewport: { width: 1280, height: 800 },
  },
  webServer: {
    command: "npm run preview",
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    timeout: 120_000,
  },
});
