import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The port comes from the start scripts (SWARM_PORT_BASE + strictPort); no
// default here, so nothing can silently bind 5173/1420.
export default defineConfig({
  plugins: [react()],
  // Only Playwright's build can break a screen on purpose (src/broken/breakHere.ts).
  define: { __VN_E2E__: JSON.stringify(process.env.VN_E2E === "1") },
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
  // crashed.html: what the window shows after several crashes in a row.
  build: { rollupOptions: { input: ["index.html", "crashed.html"] } },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
