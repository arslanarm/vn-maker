// Run Vite only on the agent's SWARM port. No 5173/1420 fallback.
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, "..");
const port = process.env.SWARM_PORT_BASE;
if (!port) {
  console.error("SWARM_PORT_BASE is not set; refusing to start Vite on a shared port.");
  process.exit(2);
}
const mode = process.argv[2] === "preview" ? ["preview"] : [];
const extra = process.argv.slice(3);
const bin = join(ui, "node_modules", ".bin", process.platform === "win32" ? "vite.cmd" : "vite");
const child = spawn(bin, [...mode, "--port", port, "--strictPort", ...extra], {
  cwd: ui,
  stdio: "inherit",
});
process.on("SIGINT", () => child.kill());
process.on("SIGTERM", () => child.kill());
child.on("exit", (code) => process.exit(code ?? 0));
