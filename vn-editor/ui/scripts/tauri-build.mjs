// Build the desktop editor. The UI is built by `npm run build` first; Tauri
// must not rerun beforeBuildCommand (its cwd is src-tauri), so it is cleared.
// The production config also bundles dist/templates as a resource; it lives in
// a generated file so normal cargo test/dev builds don't require templates.
import { spawn } from "node:child_process";
import { existsSync, writeFileSync, unlinkSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const ui = resolve(here, "..");
const tauriDir = join(ui, "../src-tauri");
const tauriBin = join(ui, "node_modules", ".bin", process.platform === "win32" ? "tauri.cmd" : "tauri");
const configPath = join(tauriDir, ".tauri-build.json");
const repo = resolve(ui, "../..");
const resources = { "../../dist/templates": "templates" };
// Bundled read-only copies for the first-run tutorial and Open example.
if (existsSync(join(repo, "examples/tutorial"))) resources["../../examples/tutorial"] = "tutorial";
if (existsSync(join(repo, "examples/demo"))) resources["../../examples/demo"] = "example";
writeFileSync(
  configPath,
  JSON.stringify({
    build: { beforeBuildCommand: "" },
    bundle: {
      active: true,
      resources,
    },
  }),
);
const child = spawn(
  tauriBin,
  ["build", "--config", configPath, ...process.argv.slice(2)],
  {
    cwd: tauriDir,
    stdio: "inherit",
    shell: process.platform === "win32",
  },
);
child.on("exit", (code) => {
  try {
    unlinkSync(configPath);
  } catch {
    /* already gone */
  }
  process.exit(code ?? 1);
});
