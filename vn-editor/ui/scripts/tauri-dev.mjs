// Start Vite on the agent's SWARM port and the Tauri desktop window pointed at
// it. Never falls back to a fixed port: SWARM_PORT_BASE is required.
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, "..");
const port = process.env.SWARM_PORT_BASE;
if (!port) {
  console.error(
    "SWARM_PORT_BASE is not set. Tauri dev must run on the agent's own port range.",
  );
  process.exit(2);
}
const npm = process.platform === "win32" ? "npm.cmd" : "npm";
const tauriBin = join(
  ui,
  "node_modules",
  ".bin",
  process.platform === "win32" ? "tauri.cmd" : "tauri",
);
const vite = spawn(npm, ["run", "dev", "--", "--port", port, "--strictPort"], {
  cwd: ui,
  stdio: "inherit",
});
const config = JSON.stringify({
  build: {
    devUrl: `http://127.0.0.1:${port}`,
    beforeDevCommand: "",
  },
});
const tauri = spawn(tauriBin, ["dev", "--config", config], {
  cwd: join(ui, "../src-tauri"),
  stdio: "inherit",
});

function stop() {
  vite.kill();
  tauri.kill();
}
process.on("SIGINT", stop);
process.on("SIGTERM", stop);
tauri.on("exit", (code) => {
  vite.kill();
  process.exit(code ?? 0);
});
