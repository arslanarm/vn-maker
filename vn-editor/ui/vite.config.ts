import react from "@vitejs/plugin-react";
import { defineConfig } from "vitest/config";

// The port comes from the start scripts (SWARM_PORT_BASE + strictPort); no
// default here, so nothing can silently bind 5173/1420.
export default defineConfig({
  plugins: [react()],
  // Test builds only: opens the stage's unfinished text field. A constant, so
  // normal builds do not even contain the field.
  define: { __STAGE_TEXT_PROBE__: JSON.stringify(process.env.VN_STAGE_TEXT_PROBE === "1") },
  server: { host: "127.0.0.1" },
  preview: { host: "127.0.0.1" },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
  },
});
