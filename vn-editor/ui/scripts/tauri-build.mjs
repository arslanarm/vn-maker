// Build the desktop editor. The UI is built by `npm run build` first; Tauri
// must not rerun beforeBuildCommand (its cwd is src-tauri), so it is cleared.
// The production config also bundles dist/templates as a resource; it lives in
// a generated file so normal cargo test/dev builds don't require templates.
// The installer also carries the game fonts: an editor without them would
// export games with blank letters, so a failed download stops the build.
// (`npm run tauri:dev` works without them and without a network.)
import { spawn, spawnSync } from "node:child_process";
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

const fontDir = join(repo, "assets-cache/fonts");
const gitBash = join(process.env.ProgramFiles ?? "C:\\Program Files", "Git/bin/bash.exe");
const bash = process.platform === "win32" && existsSync(gitBash) ? gitBash : "bash";
const fetched = spawnSync(bash, ["scripts/fetch-font.sh"], {
  cwd: repo,
  stdio: "inherit",
  env: { ...process.env, VN_FONT_CACHE: "assets-cache/fonts" },
});
// The main font, the font for letters it lacks, and the licence of each.
const fonts = ["NotoSansCJKsc-Regular.otf", "LICENSE", "NotoSans-Regular.ttf", "NotoSans-LICENSE"];
const missing = fonts.filter((name) => !existsSync(join(fontDir, name)));
if (fetched.status !== 0 || missing.length > 0) {
  console.error(
    [
      "",
      "error: the installer was not built: the game fonts are missing or damaged.",
      "Games exported by it would have blank letters.",
      ...(fetched.error ? [`scripts/fetch-font.sh did not start: ${fetched.error.message}`] : []),
      ...(missing.length ? [`Missing in assets-cache/fonts: ${missing.join(", ")}`] : []),
      "Check the network, run scripts/fetch-font.sh and build again.",
    ].join("\n"),
  );
  process.exit(1);
}
for (const name of fonts) resources[`../../assets-cache/fonts/${name}`] = `fonts/${name}`;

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
