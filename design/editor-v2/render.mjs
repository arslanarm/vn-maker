// Renders every mockup frame and storyboard to PNG. No server and no port: the repository files
// are fulfilled through Playwright routing. See README.md.
// Usage: node design/editor-v2/render.mjs [--out dir] [--only 03,board-a]
import { createRequire } from "node:module";
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { frames } from "./src/frames.mjs";
import { boards } from "./src/boards.mjs";
import { missing, setLang } from "./src/i18n.mjs";

const repo = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
const { chromium } = createRequire(join(repo, "vn-editor/ui/package.json"))("@playwright/test");
const arg = (n) => { const i = process.argv.indexOf(n); return i < 0 ? null : process.argv[i + 1]; };
const out = resolve(arg("--out") ?? join(repo, "screenshots/editor-v2"));
const only = arg("--only")?.split(",");
const want = (id) => !only || only.some((o) => id.startsWith(o));
mkdirSync(join(out, "steps"), { recursive: true });

const browser = await chromium.launch();
const context = await browser.newContext({ deviceScaleFactor: 1 });
let html = "";
await context.route("**/*", (route) => {
  const path = decodeURIComponent(new URL(route.request().url()).pathname);
  if (path === "/frame") return route.fulfill({ contentType: "text/html", body: html });
  const file = path.startsWith("/out/") ? join(out, path.slice(5)) : join(repo, path);
  return existsSync(file) ? route.fulfill({ path: file }) : route.fulfill({ status: 404 });
});
const page = await context.newPage();
const problems = [];
page.on("response", (r) => r.status() >= 400 && problems.push(`${r.status()} ${r.url()}`));

async function render(name, body, lang = "en") {
  html = `<!doctype html><html lang="${lang}"><meta charset="utf-8"><link rel="stylesheet" href="/design/editor-v2/src/style.css"><body>${body}</body></html>`;
  await page.goto("http://mock.invalid/frame");
  await page.evaluate(() => document.fonts.ready);
  const root = page.locator("body > *").first();
  const size = await root.boundingBox();
  await page.setViewportSize({ width: Math.ceil(size.width), height: Math.ceil(size.height) });
  // Labels that do not fit their control are layout bugs, most often in Russian.
  const cut = await page.evaluate(() =>
    [...document.querySelectorAll(".b,.seg span,.f,.tag,.ph h3,.mi,.rail .it,.chip,.toast,.row>label,.track,.sec,.ph,.top,.dh")]
      .filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => `${e.className}: ${e.textContent.trim().slice(0, 60)}`));
  for (const c of cut) problems.push(`${name}: cut text — ${c}`);
  // Anything drawn past a fixed panel's bottom edge would be silently clipped.
  const low = await page.evaluate(() =>
    [...document.querySelectorAll(".right,.modal")].filter((e) => e.scrollHeight > e.clientHeight + 1).map((e) => `${e.className} overflows by ${e.scrollHeight - e.clientHeight}px`));
  for (const c of low) problems.push(`${name}: ${c}`);
  await page.screenshot({ path: join(out, `${name}.png`) });
}

for (const f of frames) {
  if (!want(f.id)) continue;
  setLang(f.lang ?? "en");
  missing.clear();
  await render(f.id, f.html(), f.lang);
  for (const m of missing) problems.push(`${f.id}: no Russian text for ${JSON.stringify(m)}`);
}
setLang("en");
for (const board of boards) {
  if (!want(board.id)) continue;
  for (const [i, s] of board.steps.entries()) await render(`steps/${board.id}-${i + 1}`, s.html());
  await render(board.id, `<div class="board"><h1>${board.title}</h1><p class="lead">${board.lead}</p><div class="cells">${board.steps
    .map((s, i) => `<div><img src="/out/steps/${board.id}-${i + 1}.png"><div class="cp"><b>${i + 1}</b><div>${s.title}<br><span>${s.note}</span></div></div></div>`).join("")}</div></div>`);
}
await browser.close();
if (!only) {
  const names = [...frames.map((f) => f.id), ...boards.map((x) => x.id)];
  writeFileSync(join(out, "SHA256SUMS"), names.map((n) => `${createHash("sha256").update(readFileSync(join(out, `${n}.png`))).digest("hex")}  ${n}.png\n`).join(""));
}
if (problems.length) { console.error(problems.join("\n")); process.exitCode = 1; }
else console.log(`ok: ${out}`);
