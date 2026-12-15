// Measure player frame rate in Chromium at a chosen viewport (default 1920x1080).
// Usage (from the repo root, after preparing dist/perf/web — see README.md):
//   SWARM_PORT_BASE=22000 node scripts/perf/perf_web.mjs
// Optional flags: --web-dir <dir> --port <n> --width <n> --height <n>
//                 --seconds <n> --scenes perf_off,perf_blur12,perf_blur24
//                 --out <json> --renderer-args "--use-angle=swiftshader"
// Set PERF_CHROMIUM_PATH to use a specific GPU-enabled browser executable.
import { createRequire } from "node:module";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require(path.join(ROOT, "vn-editor/ui/node_modules/playwright")));
} catch {
  ({ chromium } = require("playwright"));
}

function arg(name, fallback) {
  const i = process.argv.indexOf(`--${name}`);
  return i >= 0 && process.argv[i + 1] !== undefined ? process.argv[i + 1] : fallback;
}
const webDir = path.resolve(arg("web-dir", path.join(ROOT, "dist/perf/web")));
const port = Number(arg("port", process.env.SWARM_PORT_BASE || "22000"));
const width = Number(arg("width", "1920"));
const height = Number(arg("height", "1080"));
const seconds = Number(arg("seconds", "5"));
const scenes = arg("scenes", "perf_off,perf_blur12,perf_blur24").split(",").filter(Boolean);
const outFile = path.resolve(arg("out", path.join(ROOT, "dist/perf/web-perf.json")));
const rendererArgs = (arg("renderer-args", process.env.PERF_BROWSER_ARGS || "--use-angle=swiftshader"))
  .split(/\s+/)
  .filter(Boolean);

if (!fs.existsSync(path.join(webDir, "game.vnb"))) {
  console.error(`missing ${path.join(webDir, "game.vnb")} — prepare dist/perf/web first (see scripts/perf/README.md)`);
  process.exit(2);
}

const server = spawn("python3", ["-m", "http.server", String(port), "--bind", "127.0.0.1"], {
  cwd: webDir,
  stdio: "ignore",
});
const stop = () => {
  try { server.kill("SIGTERM"); } catch {}
};
process.on("exit", stop);

for (let i = 0; i < 60; i++) {
  try {
    const r = await fetch(`http://127.0.0.1:${port}/`);
    if (r.ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 250));
}

const launchOptions = { args: rendererArgs };
if (process.env.PERF_CHROMIUM_PATH) launchOptions.executablePath = process.env.PERF_CHROMIUM_PATH;
const browser = await chromium.launch(launchOptions);
const errors = [];
const renderer = await (async () => {
  const ctx = await browser.newContext();
  const page = await ctx.newPage();
  const r = await page.evaluate(() => {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    if (!gl) return null;
    const ext = gl.getExtension("WEBGL_debug_renderer_info");
    return ext ? gl.getParameter(ext.UNMASKED_RENDERER_WEBGL) : gl.getParameter(gl.RENDERER);
  });
  await ctx.close();
  return r;
})();
const results = { viewport: `${width}x${height}`, renderer, browser_args: rendererArgs, scenes: {} };
for (const scene of scenes) {
  const ctx = await browser.newContext({ viewport: { width, height } });
  await ctx.addInitScript(() =>
    localStorage.setItem("vn:perf_qa:persistent", JSON.stringify({ format_version: 2, settings: { text_speed: 1000 } }))
  );
  const page = await ctx.newPage();
  page.on("console", (m) => { if (m.type() === "error") errors.push(`${scene}: ${m.text()}`); });
  page.on("pageerror", (e) => errors.push(`${scene}: pageerror ${e.message}`));
  await page.goto(`http://127.0.0.1:${port}/?scene=${scene}&audio=0`);
  await page.waitForTimeout(3000);
  const stats = await page.evaluate((durationSec) => new Promise((resolve) => {
    const times = [];
    let last = performance.now();
    const t0 = last;
    function frame(t) {
      times.push(t - last);
      last = t;
      if (t - t0 < durationSec * 1000) {
        requestAnimationFrame(frame);
        return;
      }
      times.sort((a, b) => a - b);
      const n = times.length;
      const avg = times.reduce((a, b) => a + b, 0) / n;
      resolve({
        fps: +(1000 / avg).toFixed(1),
        frames: n,
        avg_ms: +avg.toFixed(1),
        p50_ms: +times[Math.floor(n * 0.5)].toFixed(1),
        p95_ms: +times[Math.floor(n * 0.95)].toFixed(1),
        max_ms: +times[n - 1].toFixed(1),
      });
    }
    requestAnimationFrame(frame);
  }), seconds);
  results.scenes[scene] = stats;
  console.log(`${scene}: ${JSON.stringify(stats)}`);
  await ctx.close();
}
if (errors.length) results.errors = errors.slice(0, 10);
results.errors_count = errors.length;
results.timestamp = new Date().toISOString();
fs.mkdirSync(path.dirname(outFile), { recursive: true });
fs.writeFileSync(outFile, JSON.stringify(results, null, 2));
console.log(`renderer: ${renderer}`);
console.log(`wrote ${outFile} (console errors: ${errors.length})`);
await browser.close();
stop();
setTimeout(() => process.exit(0), 300);
