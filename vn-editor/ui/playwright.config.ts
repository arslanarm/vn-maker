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
    // Rebuild the mock from the current sources before serving so direct
    // `npx playwright test` runs cannot test a stale `dist/` (CI and
    // `npm run e2e` previously rebuilt only through the npm wrapper).
    command: "npm run build:mock && npm run preview",
    url: `http://127.0.0.1:${port}`,
    reuseExistingServer: false,
    env: { VN_E2E: "1" },
    // The mock build (incl. wasm) runs inside webServer; allow for a cold CI.
    timeout: 180_000,
  },
});
