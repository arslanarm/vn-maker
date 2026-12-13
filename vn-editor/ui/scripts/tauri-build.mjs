// Build the desktop editor. The UI is built by `npm run build` first; Tauri
// must not rerun beforeBuildCommand (its cwd is src-tauri), so it is cleared.
import { spawn } from "node:child_process";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, "..");
const tauriBin = join(ui, "node_modules", ".bin", process.platform === "win32" ? "tauri.cmd" : "tauri");
const config = JSON.stringify({ build: { beforeBuildCommand: "" } });
const child = spawn(tauriBin, ["build", "--config", config, ...process.argv.slice(2)], {
  cwd: join(ui, "../src-tauri"),
  stdio: "inherit",
  shell: process.platform === "win32",
});
child.on("exit", (code) => process.exit(code ?? 1));
