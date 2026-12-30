import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The port comes from the start scripts (SWARM_PORT_BASE + strictPort); no
// default here, so nothing can silently bind 5173/1420.
export default defineConfig({
  plugins: [react()],
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
  // crashed.html: what the window shows after several crashes in a row.
  build: { rollupOptions: { input: ["index.html", "crashed.html"] } },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
