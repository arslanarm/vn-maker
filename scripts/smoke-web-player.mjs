#!/usr/bin/env node
// Browser smoke test for the exported web player (Playwright Chromium).
//
// Exports two real web builds of examples/demo with vn-export-cli + the built
// web template (dist/templates/web, from scripts/build-player.sh web):
//   - demo: the normal theme;
//   - demo-adv: theme-adv.json copied over theme.json (ADV + drawer).
//   - demo-font: the demo's theme with the lines in its second font.
//   - story-ru, story-en: the tutorial, for the words of the loading screen
//     (VN_SMOKE_LOADING_SHOTS=<folder> keeps pictures of it).
// Unpacks them to dist/smoke-web/ and serves them on 127.0.0.1 at SWARM_PORT_BASE
// (or an OS-assigned free port when unset). The script drives the real wasm player
// and waits on the
// `?debug_state=1` state probe (window.__VN_DEBUG_STATE__), never fixed sleeps.
//
// Run from the repo root:  SWARM_PORT_BASE=22400 node scripts/smoke-web-player.mjs
// Playwright is resolved from vn-editor/ui/node_modules (no extra package.json).
import { createRequire } from "node:module";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import http from "node:http";
import os from "node:os";
import fs from "node:fs";
import path from "node:path";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WORK = path.join(ROOT, "dist", "smoke-web");
const TEMPLATES = path.join(ROOT, "dist", "templates");
const TEMPLATE = path.join(TEMPLATES, "web");
const REQUESTED_PORT = process.env.SWARM_PORT_BASE ? Number(process.env.SWARM_PORT_BASE) : 0;
if (!Number.isInteger(REQUESTED_PORT) || REQUESTED_PORT < 0 || REQUESTED_PORT > 65535) {
  throw new Error("SWARM_PORT_BASE must be a port number between 0 and 65535");
}
let PORT = REQUESTED_PORT;
const require = createRequire(import.meta.url);
let chromium;
try {
  ({ chromium } = require(path.join(ROOT, "vn-editor/ui/node_modules/playwright")));
} catch (error) {
  console.error("playwright is missing: run `cd vn-editor/ui && npm ci` first");
  throw error;
}

/** theme-adv.json with a still continue arrow: its pulse follows the clock, and
 * pictures of two pages are compared to the pixel. */
function advTheme() {
  const theme = JSON.parse(fs.readFileSync(path.join(ROOT, "examples", "demo", "theme-adv.json"), "utf8"));
  theme.dialogue.adv.continue_indicator = { ...theme.dialogue.adv.continue_indicator, pulse: false };
  return JSON.stringify(theme);
}

/** The demo's look with the lines in another font of the demo (#qf5f34m2). */
function fontTheme() {
  const theme = JSON.parse(fs.readFileSync(path.join(ROOT, "examples", "demo", "theme.json"), "utf8"));
  theme.fonts = { ...theme.fonts, dialogue: theme.fonts.name };
  return JSON.stringify(theme);
}

/** The default look with the line kept on show during a choice (#6urume4n). */
const QUESTION_THEME = JSON.stringify({ theme_version: 4, choices: { keep_last_line: true } });

function prepare() {
  if (!fs.existsSync(path.join(TEMPLATE, "vn-player.wasm"))) {
    throw new Error("missing dist/templates/web/vn-player.wasm — run scripts/build-player.sh web first");
  }
  fs.rmSync(WORK, { recursive: true, force: true });
  execFileSync("cargo", ["build", "-q", "-p", "vn-export", "--bin", "vn-export-cli"], {
    cwd: ROOT,
    stdio: ["ignore", "ignore", "inherit"],
  });
  const cli = path.join(ROOT, "target", "debug", "vn-export-cli");
  const exportWeb = (projectDir, outDir) => {
    const out = path.join(WORK, "export-out");
    fs.rmSync(out, { recursive: true, force: true });
    fs.mkdirSync(out, { recursive: true });
    execFileSync(
      cli,
      [projectDir, "--target", "web", "--templates", TEMPLATES, "--out", out],
      {
        cwd: ROOT,
        env: { ...process.env, VN_EXPORT_ROOT: ROOT },
        stdio: ["ignore", "ignore", "inherit"],
      },
    );
    const zipName = fs.readdirSync(out).find((name) => name.endsWith("-web.zip"));
    if (!zipName) throw new Error("vn-export-cli produced no -web.zip");
    fs.mkdirSync(outDir, { recursive: true });
    execFileSync("python3", ["-I", "-m", "zipfile", "-e", path.join(out, zipName), outDir], {
      stdio: "inherit",
    });
  };
  exportWeb(path.join(ROOT, "examples", "demo"), path.join(WORK, "demo"));
  for (const lang of ["ru", "en"]) exportWeb(path.join(ROOT, "examples", "tutorial", lang), path.join(WORK, `story-${lang}`));

  for (const [name, theme] of [["demo-adv", advTheme()], ["demo-font", fontTheme()], ["demo-question", QUESTION_THEME]]) {
    const styled = path.join(WORK, `${name}-project`);
    fs.cpSync(path.join(ROOT, "examples", "demo"), styled, { recursive: true });
    fs.writeFileSync(path.join(styled, "theme.json"), theme);
    exportWeb(styled, path.join(WORK, name));
    fs.rmSync(styled, { recursive: true, force: true });
  }

  // The demo with a zones moment after the rooftop's first line (#hmr64dus).
  const zonesProject = path.join(WORK, "demo-zones-project");
  fs.cpSync(path.join(ROOT, "examples", "demo"), zonesProject, { recursive: true });
  const rooftopFile = path.join(zonesProject, "scenes", "rooftop.json");
  const rooftop = JSON.parse(fs.readFileSync(rooftopFile, "utf8"));
  const after = rooftop.steps.findIndex((step) => step.id === ZONES.after);
  if (after < 0) throw new Error(`demo rooftop has no step ${ZONES.after}`);
  rooftop.steps.splice(after + 1, 0, {
    type: "hotspots",
    id: ZONES.step,
    hotspots: [
      { id: "door", area: { kind: "rect", ...ZONES.door }, tooltip: "Door", then: { goto: "talk" } },
      { id: "sign", area: { kind: "rect", ...ZONES.sign }, tooltip: "Sign", then: "continue" },
    ],
  });
  fs.writeFileSync(rooftopFile, JSON.stringify(rooftop, null, 2));
  // A read line and a slow change of the picture after it (#tf3x9mm5).
  fs.writeFileSync(path.join(zonesProject, "scenes", "slow_fade.json"), JSON.stringify({
    id: "slow_fade",
    title: "Slow fade",
    graph_pos: { x: 0, y: 400 },
    steps: [
      { type: "background", id: "f1", asset: "assets/images/bg_rooftop.png" },
      { type: "line", id: "f2", speaker: null, text: "Now." },
      { type: "background", id: "f3", asset: "assets/images/bg_hallway.png", transition: { kind: "fade", duration_ms: SLOW_FADE_MS } },
    ],
    exit: { type: "choice", options: [{ text: "One", target: "talk" }, { text: "Two", target: "talk" }] },
  }));
  exportWeb(zonesProject, path.join(WORK, "demo-zones"));
  fs.rmSync(zonesProject, { recursive: true, force: true });

  // The demo with things that move by themselves (#tf3x9mm5): the arrow of a
  // read line pulses, the credits scroll, and the hallway's picture changes
  // about once a second behind a choice, which has no arrow.
  const movesProject = path.join(WORK, "demo-moves-project");
  fs.cpSync(path.join(ROOT, "examples", "demo"), movesProject, { recursive: true });
  const edit = (file, change) => {
    const at = path.join(movesProject, file);
    const data = JSON.parse(fs.readFileSync(at, "utf8"));
    change(data);
    fs.writeFileSync(at, JSON.stringify(data, null, 2));
  };
  fs.writeFileSync(path.join(movesProject, "assets", "images", "slow.anim.json"), JSON.stringify({
    animation_version: 1,
    source: { kind: "sequence", frames: ["bg_rooftop", "bg_hallway"].map((name) => `assets/images/${name}.png`), fps: 1 },
    mode: "loop",
  }));
  // Eyes open for 3 s and shut for 0.1 s: the picture stands far longer than a
  // preview needs to stop.
  fs.writeFileSync(path.join(movesProject, "assets", "images", "blink.anim.json"), JSON.stringify({
    animation_version: 1,
    source: { kind: "sequence", frames: ["bg_rooftop", "bg_hallway"].map((name) => `assets/images/${name}.png`) },
    delays_ms: BLINK_MS,
    mode: "loop",
  }));
  edit("scenes/talk.json", (scene) => {
    scene.steps = [{ type: "background", id: "blink", asset: "assets/images/blink.anim.json" }];
    scene.exit = { type: "choice", options: [{ text: "One", target: "rooftop" }, { text: "Two", target: "rooftop" }] };
  });
  edit("scenes/hallway.json", (scene) => {
    scene.steps = [{ type: "background", id: "slow", asset: "assets/images/slow.anim.json" }];
    scene.exit = { type: "choice", options: [{ text: "One", target: "talk" }, { text: "Two", target: "talk" }] };
  });
  edit("theme.json", (theme) => {
    theme.dialogue.adv = { ...theme.dialogue.adv, continue_indicator: { ...theme.dialogue.adv?.continue_indicator, pulse: true } };
    theme.dialogue.mode = "adv";
    theme.extras = { ...theme.extras, credits: { ...theme.extras?.credits, auto_scroll: true, scroll_speed: 30 } };
  });
  edit("screens.json", (screens) => {
    screens.credits[0].sections = Array.from({ length: 30 }, (_, i) => ({ heading: `Part ${i + 1}`, body: "Thanks to everybody." }));
  });
  exportWeb(movesProject, path.join(WORK, "demo-moves"));
  fs.rmSync(movesProject, { recursive: true, force: true });
}

const SLOW_FADE_MS = 1500;
const BLINK_MS = [3000, 100];

// Zones of `demo-zones`, as fractions of the 1280×720 background.
const ZONES = {
  scene: "rooftop",
  after: "s4",
  step: "zones",
  door: { x: 0.05, y: 0.2, w: 0.3, h: 0.4 },
  sign: { x: 0.62, y: 0.15, w: 0.25, h: 0.25 },
};

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".wasm": "application/wasm",
  ".vnb": "application/octet-stream",
  ".json": "application/json",
  ".png": "image/png",
};

function serve(dir) {
  const server = http.createServer((req, res) => {
    const rel = decodeURIComponent((req.url || "/").split("?")[0]);
    let file = path.resolve(dir, "." + rel);
    if (!file.startsWith(path.resolve(dir) + path.sep) && file !== path.resolve(dir)) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    if (fs.existsSync(file) && fs.statSync(file).isDirectory()) {
      file = path.join(file, "index.html");
    }
    if (!fs.existsSync(file)) {
      res.writeHead(404);
      res.end("not found");
      return;
    }
    res.writeHead(200, {
      "content-type": MIME[path.extname(file)] || "application/octet-stream",
      "cache-control": "no-store",
    });
    fs.createReadStream(file).pipe(res);
  });
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(PORT, "127.0.0.1", () => resolve(server));
  });
}

const failures = [];
let activePage = null;

async function waitState(page, predicate, description, timeoutMs = 15000) {
  const started = Date.now();
  let last = null;
  while (Date.now() - started < timeoutMs) {
    last = await page.evaluate(() => window.__VN_DEBUG_STATE__ || null);
    if (last && predicate(last)) return last;
    await page.waitForTimeout(40);
  }
  throw new Error(`timed out waiting for ${description}; last state=${JSON.stringify(last)}`);
}

async function frames(page, count = 2) {
  await page.evaluate(
    (n) =>
      new Promise((resolve) => {
        let left = n;
        function step() {
          left -= 1;
          if (left <= 0) resolve();
          else requestAnimationFrame(step);
        }
        requestAnimationFrame(step);
      }),
    count,
  );
}

async function press(page, key) {
  await page.keyboard.press(key);
  await frames(page, 2);
}

async function selectLabel(page, labels, description) {
  const wanted = (Array.isArray(labels) ? labels : [labels]).map((label) => label.toLowerCase());
  for (let i = 0; i < 24; i++) {
    const state = await page.evaluate(() => window.__VN_DEBUG_STATE__ || null);
    if (state?.label && wanted.some((label) => state.label.toLowerCase() === label || state.label.toLowerCase().startsWith(label))) {
      return state;
    }
    await press(page, "ArrowDown");
  }
  throw new Error(`could not select ${description} (${labels.join("/")})`);
}

/** Space and Enter, pressed or held, take no answer until one is highlighted. */
async function takesNoAnswer(page, scene, when) {
  const onChoice = (state) => state.screen === "choice" && state.scene === scene;
  for (const key of ["Space", "Enter", "Space"]) await press(page, key);
  // A second `down` without an `up` is the key repeating.
  for (let i = 0; i < 6; i++) {
    await page.keyboard.down("Space");
    await frames(page, 1);
  }
  await page.keyboard.up("Space");
  await frames(page, 3);
  const state = await page.evaluate(() => window.__VN_DEBUG_STATE__ || null);
  if (!state || !onChoice(state) || state.label) {
    throw new Error(`${when}: Space or Enter took or highlighted an answer: ${JSON.stringify(state)}`);
  }
}

async function advanceUntil(page, predicate, description, { useClick = false, max = 40 } = {}) {
  for (let i = 0; i < max; i++) {
    const state = await page.evaluate(() => window.__VN_DEBUG_STATE__ || null);
    if (state && predicate(state)) return state;
    if (useClick) await page.mouse.click(640, 360);
    else await press(page, "Space");
    await frames(page, 2);
  }
  throw new Error(`did not reach ${description}`);
}

function makePage(browser, url, consoleErrors) {
  const context = browser.newContext({ viewport: { width: 1280, height: 720 } });
  return context.then(async (ctx) => {
    const page = await ctx.newPage();
    page.on("console", (message) => {
      const text = message.text();
      if (message.type() === "error" || /glBindTexture/i.test(text)) {
        consoleErrors.push(`${message.type()}: ${text}`);
      }
    });
    page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
    await page.goto(url);
    return { ctx, page };
  });
}

async function shotOnFailure(page, name) {
  try {
    if (!page) return;
    const file = path.join(WORK, `failure-${name}.png`);
    await page.screenshot({ path: file });
    console.error(`saved failure screenshot: ${file}`);
  } catch {}
}

async function runNormal(browser, consoleErrors) {
  const { ctx, page } = await makePage(
    browser,
    `http://127.0.0.1:${PORT}/demo/?debug_state=1`,
    consoleErrors,
  );
  activePage = page;
  try {
    await waitState(page, (state) => state.screen === "splash", "splash");
    await press(page, "Enter");
    await waitState(page, (state) => state.screen === "title", "title");
    const title = await page.evaluate(() => window.__VN_DEBUG_STATE__);
    if (!title.label) throw new Error("title has no selected button label");
    await press(page, "Enter");
    await waitState(
      page,
      (state) => state.screen === "story" && state.scene === "rooftop",
      "first rooftop line",
    );

    // Fast Alt+Enter never advances the story on web (3 taps).
    const assertSameStoryState = (before, after, tap) => {
      if (
        after.screen !== before.screen ||
        after.scene !== before.scene ||
        after.step !== before.step ||
        (after.label ?? null) !== (before.label ?? null)
      ) {
        throw new Error(
          `fast Alt+Enter tap ${tap + 1} advanced/confirmed the story: ` +
            `${JSON.stringify(before)} -> ${JSON.stringify(after)}`,
        );
      }
    };
    for (let tap = 0; tap < 3; tap++) {
      const before = await waitState(
        page,
        (state) => state.screen === "story" && state.hidden === false,
        "story before Alt+Enter",
      );
      await page.keyboard.press("Alt+Enter");
      // Wait on the debug-state probe (not a fixed frame count): a reversible
      // H toggle emits a fresh state after Alt+Enter has been processed.
      await page.keyboard.press("H");
      const hidden = await waitState(
        page,
        (state) => state.hidden === true,
        `H hide after Alt+Enter tap ${tap + 1}`,
        30000,
      );
      assertSameStoryState(before, hidden, tap);
      await page.keyboard.press("H");
      const shown = await waitState(
        page,
        (state) => state.hidden === false,
        `H show after Alt+Enter tap ${tap + 1}`,
        30000,
      );
      assertSameStoryState(before, shown, tap);
    }

    // H twice hides and restores the UI without advancing.
    const beforeHide = await page.evaluate(() => window.__VN_DEBUG_STATE__);
    await press(page, "H");
    await waitState(page, (state) => state.hidden === true, "H hide UI");
    await press(page, "H");
    const shown = await waitState(page, (state) => state.hidden === false, "H show UI");
    if (shown.scene !== beforeHide.scene || shown.step !== beforeHide.step) {
      throw new Error("H advanced the story");
    }

    // F5 / F9 quick save and quick load.
    const saved = await page.evaluate(() => window.__VN_DEBUG_STATE__);
    await press(page, "F5");
    const start = Date.now();
    let quickSaved = false;
    while (Date.now() - start < 5000) {
      quickSaved = await page.evaluate(() => Object.keys(localStorage).some((key) => key.endsWith(":quick")));
      if (quickSaved) break;
      await frames(page, 1);
    }
    if (!quickSaved) throw new Error("F5 did not write a quick save");
    await advanceUntil(
      page,
      (state) =>
        state.screen === "story" &&
        (state.scene !== saved.scene || state.step !== saved.step),
      "story advanced after quick save",
      { max: 12 },
    );
    await press(page, "F9");
    await waitState(
      page,
      (state) =>
        state.screen === saved.screen &&
        state.scene === saved.scene &&
        state.step === saved.step,
      "quick load restores the saved state",
    );

    // Esc -> pause -> Settings -> back -> Extras/Jukebox play+stop -> Help -> Resume.
    await press(page, "Escape");
    await waitState(page, (state) => state.screen === "pause", "pause menu");

    await selectLabel(page, ["Настройки", "Settings"], "Settings");
    await press(page, "Enter");
    await waitState(page, (state) => state.screen === "settings", "Settings screen");
    await press(page, "Escape");
    await waitState(page, (state) => state.screen === "pause", "pause after Settings");

    await selectLabel(page, ["Экстра", "Extras"], "Extras");
    await press(page, "Enter");
    await waitState(page, (state) => state.screen === "extras", "Extras screen");
    await waitState(page, (state) => state.playing === false, "jukebox stopped initially");
    await press(page, "Enter");
    await waitState(page, (state) => state.playing === true, "jukebox playing");
    await press(page, "ArrowRight");
    await press(page, "ArrowRight");
    await press(page, "Enter");
    await waitState(page, (state) => state.playing === false, "jukebox stopped");
    await press(page, "Escape");
    await waitState(page, (state) => state.screen === "pause", "pause after Extras");

    await selectLabel(page, ["Справка", "Help"], "Help");
    await press(page, "Enter");
    await waitState(page, (state) => state.screen === "help", "Help screen");
    await press(page, "Escape");
    await waitState(page, (state) => state.screen === "pause", "pause after Help");

    await selectLabel(page, ["Продолжить", "Resume", "Continue"], "Resume");
    await press(page, "Enter");
    await waitState(page, (state) => state.screen === "story", "story after Resume");

    // Story path: a few lines -> choice "Say hello" -> talk -> click -> second choice -> End.
    await advanceUntil(page, (state) => state.screen === "choice" && state.scene === "rooftop", "rooftop choice");
    await takesNoAnswer(page, "rooftop", "a choice just reached with Space");
    const rooftopChoice = (state) => state.screen === "choice" && state.scene === "rooftop";
    const talkLine = (state) => state.screen === "story" && state.scene === "talk";
    await press(page, "F5");
    await selectLabel(page, ["Say hello"], "Say hello choice");
    await press(page, "Enter");
    await waitState(page, talkLine, "talk line before going back");
    await press(page, "PageUp");
    await waitState(page, rooftopChoice, "rooftop choice after going back");
    await takesNoAnswer(page, "rooftop", "a choice gone back to");
    await selectLabel(page, ["Say hello"], "Say hello choice after going back");
    await press(page, "Enter");
    await waitState(page, talkLine, "talk line before the quick load");
    await press(page, "F9");
    await waitState(page, rooftopChoice, "rooftop choice from the quick save");
    await takesNoAnswer(page, "rooftop", "a choice loaded from a save");
    await selectLabel(page, ["Say hello"], "Say hello choice after the load");
    await press(page, "Enter");
    await waitState(
      page,
      (state) => state.screen === "story" && state.scene === "talk",
      "talk line",
    );
    await advanceUntil(
      page,
      (state) => state.screen === "choice" && state.scene === "talk",
      "second choice",
      { useClick: true },
    );
    // The mouse still lies where the last line was clicked.
    await takesNoAnswer(page, "talk", "a choice that came up under the mouse");
    await selectLabel(page, ["Ask about school"], "Ask about school choice");
    await press(page, "Enter");
    await advanceUntil(page, (state) => state.screen === "end", "End screen");
    await waitState(page, (state) => state.screen === "end", "End state");
  } catch (error) {
    await shotOnFailure(page, "normal");
    throw error;
  } finally {
    activePage = null;
    await ctx.close();
  }
}

async function runAdv(browser, consoleErrors) {
  const { ctx, page } = await makePage(
    browser,
    `http://127.0.0.1:${PORT}/demo-adv/?scene=rooftop&debug_state=1`,
    consoleErrors,
  );
  activePage = page;
  try {
    await waitState(page, (state) => state.screen === "story", "ADV story");
    const advLine = await waitState(
      page,
      (state) => state.screen === "story" && state.drawer === false,
      "drawer closed initially",
    );
    await press(page, "Q");
    await waitState(page, (state) => state.drawer === true, "drawer open");
    // H while the drawer is open hides it; a click only restores the UI.
    await press(page, "H");
    await waitState(page, (state) => state.hidden === true, "ADV H hide with drawer");
    await page.mouse.click(640, 360);
    const restored = await waitState(page, (state) => state.hidden === false, "ADV click restores UI");
    if (restored.scene !== advLine.scene || restored.step !== advLine.step) {
      throw new Error("ADV click while hidden advanced the story");
    }
    await press(page, "H");
    await waitState(page, (state) => state.hidden === true, "ADV H hide");
    await press(page, "H");
    await waitState(page, (state) => state.hidden === false, "ADV H show");
    await press(page, "Q");
    await waitState(page, (state) => state.drawer === true, "drawer reopen");
    await press(page, "Q");
    await waitState(page, (state) => state.drawer === false, "drawer close");
  } catch (error) {
    await shotOnFailure(page, "adv");
    throw error;
  } finally {
    activePage = null;
    await ctx.close();
  }
}

/** The line a choice answers stays in its box: the box takes no answer, its
 * quick menu works, and the answers still take the mouse. */
async function runQuestionSmoke(browser, consoleErrors) {
  const { ctx, page } = await makePage(
    browser,
    `http://127.0.0.1:${PORT}/demo-question/?scene=rooftop&debug_state=1`,
    consoleErrors,
  );
  activePage = page;
  // Held for some frames: the player reads the mouse once a frame.
  const click = async (x, y, to = null) => {
    await page.mouse.move(x, y);
    await frames(page, 3);
    await page.mouse.down();
    await frames(page, 3);
    if (to) await page.mouse.move(to.x, to.y);
    await frames(page, 3);
    await page.mouse.up();
    await frames(page, 6);
  };
  const save = { x: 551, y: 667 };
  try {
    await waitState(page, (state) => state.screen === "story", "story before the question");
    const choice = await advanceUntil(page, (state) => state.screen === "choice", "choice with its question");
    const still = async (what) => {
      const state = await page.evaluate(() => window.__VN_DEBUG_STATE__);
      if (state.screen !== "choice" || state.step !== choice.step) throw new Error(`${what}: ${JSON.stringify(state)}`);
    };
    await click(700, 560);
    await still("a click on the question's box");
    await click(save.x, save.y);
    await waitState(page, (state) => state.screen === "save", "Save from the quick menu at a choice");
    await press(page, "Escape");
    await waitState(page, (state) => state.screen === "choice", "the choice after saving");
    await still("back from the Save screen");
    await click(640, 190, save);
    await still("a press on an answer let go on the quick menu");
    await click(640, 190);
    await waitState(page, (state) => state.screen !== "choice", "an answer picked with the mouse");

    // The editor's stage at the choice: the box is named with its own moment,
    // and the answers with the room their place is counted in.
    const { steps } = JSON.parse(fs.readFileSync(path.join(ROOT, "examples/demo/scenes/talk.json"), "utf8"));
    const at = steps.findIndex((step) => step.type === "choice");
    const line = steps.slice(0, at).filter((step) => step.type === "line").pop();
    const elements = await page.evaluate(
      (src) =>
        new Promise((resolve, reject) => {
          const frame = document.createElement("iframe");
          frame.src = src;
          frame.style.cssText = "position:fixed;inset:0;z-index:9;border:0;width:1280px;height:720px";
          setTimeout(() => reject(new Error("no stage elements at a choice")), 20000);
          window.addEventListener("message", (event) => {
            if (event.source !== frame.contentWindow || !event.data) return;
            if (event.data.type === "vn-preview-capabilities") frame.contentWindow.postMessage({ type: "vn-preview-visual", op: "elements", seq: 1 }, "*");
            else if (event.data.seq === 1) resolve(event.data.elements);
          });
          document.body.appendChild(frame);
        }),
      `/demo-question/index.html?scene=talk&step=${steps[at].id}&still=1&audio=0&visual_edit=1`,
    );
    const box = elements.find((element) => element.id === "game.question");
    const answers = elements.find((element) => element.id === "game.choices");
    const room = answers?.room_rect;
    if (box?.step_id !== line.id || !room || room.y + room.h > box.rect.y || answers.rect.y + answers.rect.h > room.y + room.h + 0.001) {
      throw new Error(`the question on the editor's stage: ${JSON.stringify({ line: line.id, box, answers })}`);
    }
  } catch (error) {
    await shotOnFailure(page, "question");
    throw error;
  } finally {
    activePage = null;
    await ctx.close();
  }
}

async function runExportNoVisualAnswer(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${PORT}/demo/`);
    const plain = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const seen = [];
          window.addEventListener("message", (event) => {
            if (event.data && event.data.type === "vn-preview-visual-result") seen.push(event.data);
          });
          const iframe = document.createElement("iframe");
          iframe.src = "/demo/index.html";
          iframe.style.width = "1280px";
          iframe.style.height = "720px";
          iframe.onload = () => {
            iframe.contentWindow.postMessage({ type: "vn-preview-visual", seq: 1, op: "elements" }, "*");
            iframe.contentWindow.postMessage({ type: "vn-preview-visual", seq: 2, op: "layout" }, "*");
            setTimeout(() => resolve(seen.length), 600);
          };
          document.body.appendChild(iframe);
        }),
    );
    if (plain !== 0) throw new Error(`exported web game answered ${plain} visual query message(s) without visual_edit=1`);
    const preview = await page.evaluate(
      () =>
        new Promise((resolve) => {
          const seen = [];
          const caps = [];
          window.addEventListener("message", (event) => {
            const data = event.data;
            if (!data) return;
            if (data.type === "vn-preview-capabilities") caps.push(data);
            if (data.type === "vn-preview-visual-result") seen.push(data);
          });
          const iframe = document.createElement("iframe");
          iframe.src = "/demo/index.html?screen=title&still=1&audio=0";
          iframe.style.width = "1280px";
          iframe.style.height = "720px";
          iframe.onload = () => {
            iframe.contentWindow.postMessage({ type: "preview_capabilities_request" }, "*");
            iframe.contentWindow.postMessage({ type: "vn-preview-visual", seq: 3, op: "elements" }, "*");
            setTimeout(() => resolve({ caps: caps.length, visual: caps.filter((c) => "visual_query" in c).length, answers: seen.length }), 600);
          };
          document.body.appendChild(iframe);
        }),
    );
    if (preview.caps === 0 || preview.visual !== 0 || preview.answers !== 0) {
      throw new Error(`preview without visual_edit declared visual_query or answered: ${JSON.stringify(preview)}`);
    }
  } finally {
    await context.close();
  }
}

async function runVisualEditSmoke(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${PORT}/demo/`);
    const result = await page.evaluate(
      () =>
        new Promise((resolve, reject) => {
          const caps = [];
          const iframe = document.createElement("iframe");
          iframe.src = "/demo/index.html?screen=title&still=1&audio=0&visual_edit=1";
          iframe.style.width = "1280px";
          iframe.style.height = "720px";
          const timer = setTimeout(() => reject(new Error("visual_edit query timed out")), 10000);
          window.addEventListener("message", (event) => {
            const data = event.data;
            if (!data) return;
            if (data.type === "vn-preview-capabilities") {
              if (!caps.length) iframe.contentWindow.postMessage({ type: "vn-preview-visual", seq: 1, op: "elements" }, "*");
              caps.push(data);
            }
            if (data.type === "vn-preview-visual-result") {
              clearTimeout(timer);
              resolve({ caps, result: data });
            }
          });
          iframe.onload = () => iframe.contentWindow.postMessage({ type: "preview_capabilities_request" }, "*");
          document.body.appendChild(iframe);
        }),
    );
    if (!result.caps.some((c) => c.visual_query === 1)) throw new Error("visual_query capability missing with visual_edit=1");
    if (!result.result.elements || result.result.elements.length === 0) throw new Error("visual query returned no elements with visual_edit=1");
  } finally {
    await context.close();
  }
}

/** examples/demo as the payload of a `swap_project` message. */
function demoSnapshot() {
  const demo = path.join(ROOT, "examples", "demo");
  const read = (rel) => JSON.parse(fs.readFileSync(path.join(demo, rel), "utf8"));
  const dir = (rel) => fs.readdirSync(path.join(demo, rel)).filter((name) => name.endsWith(".json")).sort();
  const characters = Object.fromEntries(dir("characters").map((name) => {
    const value = read(`characters/${name}`);
    return [value.id, value];
  }));
  const scenes = Object.fromEntries(dir("scenes").map((name) => {
    const value = read(`scenes/${name}`);
    return [value.id, value];
  }));
  return {
    project_json: JSON.stringify({ meta: read("project.json"), characters, scenes }),
    theme_json: JSON.stringify(read("theme.json")),
    screens_json: JSON.stringify(read("screens.json")),
  };
}

/** Menu previews stay drawn after a real swap, including after switching cards. */
async function runMenuPreviewSwapSmoke(browser) {
  const snapshot = demoSnapshot();
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${PORT}/demo/`);
    const result = await page.evaluate(async (payload) => {
      const waitFor = (test, label) => new Promise((resolve, reject) => {
        const started = performance.now();
        const tick = () => {
          const value = test();
          if (value) return resolve(value);
          if (performance.now() - started > 20000) return reject(new Error(`timed out waiting for ${label}`));
          requestAnimationFrame(tick);
        };
        tick();
      });
      const seen = { debug: [], visual: [], ready: [], caps: [] };
      window.addEventListener("message", (event) => {
        const data = event.data || {};
        if (data.type === "vn-debug-state") seen.debug.push(data);
        if (data.type === "vn-preview-visual-result") seen.visual.push(data);
        if (data.type === "vn-preview-ready") seen.ready.push(data);
        if (data.type === "vn-preview-capabilities") seen.caps.push(data);
      });
      let seq = 10;
      const results = [];
      for (const screen of ["title", "settings", "title"]) {
        const before = { debug: seen.debug.length, visual: seen.visual.length, ready: seen.ready.length, caps: seen.caps.length };
        const frame = document.createElement("iframe");
        frame.src = `/demo/index.html?screen=${screen}&still=1&audio=0&visual_edit=1&debug_state=1`;
        frame.style.cssText = "position:fixed;inset:0;z-index:9;border:0;width:1280px;height:720px";
        document.body.appendChild(frame);
        await waitFor(
          () => seen.ready.length > before.ready && seen.caps.length > before.caps && seen.debug.length > before.debug,
          `${screen} ready state`,
        );
        await waitFor(
          () => frame.contentWindow.__VN_DEBUG_STATE__?.screen === screen,
          `${screen} menu state`,
        );
        const ask = (message) => new Promise((resolve, reject) => {
          const id = ++seq;
          const timer = setTimeout(() => reject(new Error(`no visual answer for ${screen}`)), 20000);
          const stop = setInterval(() => {
            const hit = seen.visual.find((item) => item.seq === id);
            if (!hit) return;
            clearInterval(stop);
            clearTimeout(timer);
            resolve(hit);
          }, 10);
          frame.contentWindow.postMessage({ ...message, seq: id }, "*");
        });
        const initial = await ask({ type: "vn-preview-visual", op: "layout" });
        let revision = initial.revision;
        for (let round = 0; round < 3; round += 1) {
          frame.contentWindow.postMessage({ type: "swap_project", ...payload }, "*");
          const started = performance.now();
          let layout = await ask({ type: "vn-preview-visual", op: "layout" });
          while (layout.revision <= revision) {
            if (performance.now() - started > 20000) throw new Error(`timed out waiting for ${screen} swap ${round + 1}`);
            await new Promise((resolve) => requestAnimationFrame(resolve));
            layout = await ask({ type: "vn-preview-visual", op: "layout" });
          }
          revision = layout.revision;
          const state = frame.contentWindow.__VN_DEBUG_STATE__?.screen ?? null;
          if (state !== screen) throw new Error(`${screen} disappeared after swap ${round + 1}: state=${state}`);
          results.push({ screen, round, revision, state });
        }
        frame.remove();
      }
      return results;
    }, snapshot);
    if (!Array.isArray(result) || result.length !== 9) {
      throw new Error(`menu preview swap smoke returned ${JSON.stringify(result)}`);
    }
  } finally {
    await context.close();
  }
}

/** A small JPEG card against the big picture; one page against another. */
const CARD_OFF = 6;
const PAGE_OFF = 0.05;

/** A theme taken in place changes only the look (#k5szhpks): the pages that show
 * the story keep its background, characters, line, answers and backlog. The look
 * goes there and back: the picture must be the first one again, to the pixel. */
async function runStorySwapSmoke(browser) {
  const snapshot = demoSnapshot();
  const theme = JSON.parse(snapshot.theme_json);
  theme.dialogue.text.size += 8;
  theme.dialogue.box.opacity = 0.5;
  theme.choices = { ...theme.choices, height: (theme.choices?.height ?? 58) + 20 };
  theme.strings = { ...theme.strings, headings: { ...theme.strings?.headings, pause: "Break", backlog: "Read before", the_end: "Fin" } };
  const other = { ...snapshot, theme_json: JSON.stringify(theme) };
  const pages = {
    ...Object.fromEntries(["normal", "choice", "end", "no_quicksave", "empty_backlog", "nothing_to_skip"].map((state) => [`game/${state}`, `screen=game&state=${state}`])),
    pause: "screen=pause",
    backlog: "screen=backlog",
    scene: `scene=${ZONES.scene}&step=${ZONES.after}`,
  };
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  try {
    await Promise.all(Object.entries(pages).map(async ([name, query]) => {
      const open = async (build) => {
        const page = await context.newPage();
        await page.goto(`http://127.0.0.1:${PORT}/demo/ASSETS-none`);
        await page.setContent("<body style='margin:0'></body>");
        await page.evaluate((src) => {
          window.answers = [];
          window.addEventListener("message", ({ data }) => {
            if (data?.type === "vn-preview-visual-result" || data?.type === "vn-preview-moment-still-result") window.answers.push(data);
            if (data?.type === "vn-preview-error") window.failed = JSON.stringify(data);
            if (data?.type === "vn-preview-capabilities") window.keeps = data.swap_keeps_stage;
          });
          const frame = document.createElement("iframe");
          frame.src = src;
          frame.style.cssText = "border:0;width:1280px;height:720px;display:block";
          document.body.appendChild(frame);
          // A page not up yet hears nothing: ask until it answers.
          window.asking = setInterval(() => {
            if (window.answers.some((item) => item.elements?.length)) return clearInterval(window.asking);
            frame.contentWindow.postMessage({ type: "vn-preview-visual", seq: 0, op: "elements" }, "*");
          }, 100);
        }, `/${build}/index.html?${query}&still=1&audio=0&visual_edit=1`);
        await page.waitForFunction(() => window.failed || window.answers.some((item) => item.elements?.length), null, { timeout: 60000 });
        return page;
      };
      const page = await open("demo");
      let seq = 0;
      /** The picture once the player has drawn all it was sent. */
      const picture = async (payload, page) => {
        seq += 1;
        await page.evaluate(({ payload, seq }) => {
          const player = document.querySelector("iframe").contentWindow;
          if (payload) player.postMessage({ type: "swap_project", ...payload }, "*");
          player.postMessage({ type: "vn-preview-visual", seq, op: "elements" }, "*");
        }, { payload, seq });
        await page.waitForFunction((seq) => window.failed || window.answers.some((item) => item.seq === seq), seq, { timeout: 60000 });
        const failed = await page.evaluate(() => window.failed);
        if (failed) throw new Error(`${name}: ${failed}`);
        let shot = await page.screenshot();
        for (let tries = 0; tries < 40; tries += 1) {
          await page.waitForTimeout(100);
          const next = await page.screenshot();
          if (next.equals(shot)) return shot;
          shot = next;
        }
        throw new Error(`${name}: the picture never settles`);
      };
      /** How far two pictures are apart, 0-255 per colour of a pixel; the second
       * is made as large as the first. */
      const apart = (first, second) => page.evaluate(async (urls) => {
        const images = await Promise.all(urls.map(async (url) => createImageBitmap(await (await fetch(url)).blob())));
        const [a, b] = images.map((image) => {
          const canvas = new OffscreenCanvas(images[0].width, images[0].height), context = canvas.getContext("2d");
          context.imageSmoothingQuality = "high";
          context.drawImage(image, 0, 0, canvas.width, canvas.height);
          return context.getImageData(0, 0, canvas.width, canvas.height).data;
        });
        return a.reduce((sum, value, index) => sum + Math.abs(value - b[index]), 0) / a.length;
      }, [first, second]);
      const png = (shot) => `data:image/png;base64,${shot.toString("base64")}`;
      /** The card of this screen, drawn by the same player. */
      const card = async () => {
        seq += 1;
        return page.evaluate(async ({ seq, state }) => {
          document.querySelector("iframe").contentWindow.postMessage({ type: "vn-preview-moment-still", seq, screen: "game", state, large: true }, "*");
          let answer;
          while (!(answer = window.answers.find((item) => item.seq === seq))) await new Promise((done) => setTimeout(done, 20));
          if (!answer.bytes) throw new Error(`no card: ${answer.error}`);
          return `data:image/jpeg;base64,${btoa(String.fromCharCode(...new Uint8Array(answer.bytes)))}`;
        }, { seq, state: name.slice("game/".length) });
      };
      const cards = name.startsWith("game/") ? [] : null;
      const first = await picture(null, page);
      if ((await page.evaluate(() => window.keeps)) !== 1) throw new Error("swap_keeps_stage capability missing");
      cards?.push([await card(), first]);
      const edited = await picture(other, page);
      cards?.push([await card(), edited]);
      const back = await picture(snapshot, page);
      for (const [still, shot] of cards ?? []) {
        const off = await apart(still, png(shot));
        if (off > CARD_OFF) throw new Error(`${name}: the big preview is ${off.toFixed(2)} from its card`);
      }
      if (first.equals(edited)) throw new Error(`${name}: the new look is not drawn`);
      if (!first.equals(back)) {
        [first, edited, back].forEach((shot, index) => fs.writeFileSync(path.join(WORK, `swap-${name.replace("/", "-")}-${index}.png`), shot));
        throw new Error(`${name}: the look put back shows another picture (${WORK}/swap-*.png)`);
      }
      // Another style altogether looks as in a page built with it; only the
      // edges of letters may differ (they lie elsewhere in the font's texture).
      const like = async (build, theme_json) => {
        const swapped = await picture({ ...snapshot, theme_json }, page);
        const built = await open(build);
        const fresh = await picture(null, built);
        await built.close();
        const off = await apart(png(swapped), png(fresh));
        if (off > PAGE_OFF) {
          [swapped, fresh].forEach((shot, index) => fs.writeFileSync(path.join(WORK, `swap-${name.replace("/", "-")}-${build}-${index}.png`), shot));
          throw new Error(`${name}: a style taken in place is ${off.toFixed(2)} from the page ${build} built with it (${WORK}/swap-*-${build}-*.png)`);
        }
        return fresh;
      };
      await like("demo-adv", advTheme());
      // Fonts come with the style: also those the page did not start with.
      const lettered = await like("demo-font", fontTheme());
      if (name === "game/normal" && lettered.equals(first)) throw new Error(`${name}: demo-font looks like the demo`);
      await page.close();
    }));
  } finally {
    await context.close();
  }
}

/** Editor v2 stage in the real player: story elements of the step on screen,
 * live patches, text metrics, fonts and off-screen stills. */
async function runStageSmoke(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  try {
    await page.goto(`http://127.0.0.1:${PORT}/demo/`);
    const project = JSON.parse(fs.readFileSync(path.join(ROOT, "examples/demo/project.json"), "utf8"));
    const start = project.meta?.start_scene ?? project.start_scene;
    const scene = JSON.parse(fs.readFileSync(path.join(ROOT, `examples/demo/scenes/${start}.json`), "utf8"));
    const show = scene.steps.findIndex((step) => step.type === "show");
    const line = scene.steps.slice(show).find((step) => step.type === "line");
    const result = await page.evaluate(
      async ({ sceneId, stepId, character }) => {
        const frame = document.createElement("iframe");
        frame.src = `/demo/index.html?scene=${sceneId}&step=${stepId}&still=1&audio=0&visual_edit=1`;
        frame.style.cssText = "position:fixed;inset:0;z-index:9;border:0;width:1280px;height:720px";
        const waiting = new Map();
        const ready = new Promise((resolve) => {
          window.addEventListener("message", (event) => {
            if (event.source !== frame.contentWindow || !event.data) return;
            if (event.data.type === "vn-preview-capabilities") resolve(event.data);
            waiting.get(event.data.seq)?.(event.data);
          });
        });
        document.body.appendChild(frame);
        let seq = 0;
        const ask = (message) =>
          new Promise((resolve, reject) => {
            seq += 1;
            const timer = setTimeout(() => reject(new Error(`no answer to ${JSON.stringify(message)}`)), 20000);
            waiting.set(seq, (data) => {
              clearTimeout(timer);
              resolve(data);
            });
            frame.contentWindow.postMessage({ ...message, seq }, "*");
          });
        const caps = await ready;
        const elements = async () => (await ask({ type: "vn-preview-visual", op: "elements" })).elements;
        const patch = (value) => ask({ type: "vn-preview-live-patch", patch: value });
        const before = await elements();
        const id = `game.sprite.${character}`;
        const moved = await patch({ sprites: { [character]: { x: 1.2, y: 1.1, scale: 1.5 } } });
        const after = await elements();
        const refused = await patch({ sprites: { [character]: { scale: 50 } }, camera: { zoom: 2 } });
        const unchanged = await elements();
        const text = (await ask({ type: "vn-preview-visual", op: "text", hide_text: true })).text;
        const font = await ask({ type: "vn-preview-font", file: text.font_file });
        const sameFont = await ask({ type: "vn-preview-font", file: text.font_file, have: font.hash });
        const noFont = await ask({ type: "vn-preview-font", file: "project.json" });
        const still = (extra) =>
          ask({ type: "vn-preview-moment-still", scene: sceneId, step: stepId, ...extra });
        const first = await still({});
        const again = await still({ have: first.key });
        const unknown = await still({ step: "no-such-step" });
        // Whole screens and a theme of the still's own (moment_stills 2).
        const screen = (id, extra) => ask({ type: "vn-preview-moment-still", screen: id, large: true, ...extra });
        const screens = [];
        for (const id of ["title", "settings", "save", "load", "extras", "help", "splash", "game", "pause", "backlog"]) {
          const answer = await screen(id);
          screens.push({ id, key: answer.key, error: answer.error, size: answer.bytes?.byteLength ?? 0 });
        }
        const blurred = { menus: { chrome: { backdrop: { game_frame_blur: 12 } } } };
        const themed = [await screen("pause", { theme: null }), await screen("pause", { theme: blurred })];
        const themedKeys = themed.map((answer) => (answer.bytes ? answer.key : answer.error));
        const badScreens = [
          (await screen("nope")).error,
          (await screen("title", { theme: { title: { background: "assets/no-such.png" } } })).error,
        ];
        const exit = await ask({ type: "vn-preview-moment-still", scene: sceneId, exit: true });
        const noExit = await ask({ type: "vn-preview-moment-still", scene: "no-such-scene", exit: true });
        const exitChoice = { key: exit.key, size: exit.bytes?.byteLength ?? 0, refused: noExit.error };
        const hidden = (await ask({ type: "vn-preview-visual", op: "text" })).text.hidden;
        const find = (list) => list.find((element) => element.id === id);
        return {
          caps, moved, refused, text, hidden, unknown, again, screens, exitChoice, themedKeys, badScreens,
          sprite: [find(before), find(after), find(unchanged)],
          font: font.bytes?.byteLength ?? 0,
          sameFont: sameFont.unchanged === true && !sameFont.bytes,
          noFont: noFont.error,
          stillBase64: btoa(String.fromCharCode(...new Uint8Array(first.bytes ?? []))),
          still: { key: first.key, head: [...new Uint8Array(first.bytes ?? []).slice(0, 2)], size: first.bytes?.byteLength },
        };
      },
      { sceneId: start, stepId: line.id, character: scene.steps[show].character },
    );
    const check = (ok, what) => {
      if (!ok) throw new Error(`stage: ${what}: ${JSON.stringify(result).slice(0, 2000)}`);
    };
    const { caps } = result;
    check(caps.text_overlay && caps.live_patch && caps.story_elements && caps.moment_stills === 2, "capabilities");
    const [before, after, unchanged] = result.sprite;
    check(before?.source === "scene" && before.scene_id === start && before.step_id === scene.steps[show].id, "mapping");
    check(before.visible_rect, "visible_rect");
    check(typeof result.moved.frame_ms === "number" && !result.moved.error, "live patch ack");
    check(after.values.x === 1.2 && after.values.scale === 1.5 && after.rect.h > before.rect.h * 1.4, "patched character");
    check(result.refused.error && JSON.stringify(unchanged) === JSON.stringify(after), "refused patch changed the stage");
    check(result.text.rect && result.text.font.ascent > 0 && result.text.lines.length > 0, "text metrics");
    check(result.font > 1000 && result.sameFont && result.noFont, "font bytes");
    check(result.still.head[0] === 0xff && result.still.head[1] === 0xd8 && result.still.size <= 32 * 1024, "still");
    // Render targets are read bottom row first: the still must be the right way up.
    const shot = (await page.locator("iframe").screenshot()).toString("base64");
    const [upright, flipped] = await page.evaluate(
      async ([live, still]) => {
        const pixels = async (url, flip) => {
          const image = new Image();
          image.src = url;
          await image.decode();
          const canvas = document.createElement("canvas");
          canvas.width = 64;
          canvas.height = 36;
          const context = canvas.getContext("2d");
          if (flip) context.setTransform(1, 0, 0, -1, 0, 36);
          context.drawImage(image, 0, 0, 64, 36);
          return context.getImageData(0, 0, 64, 36).data;
        };
        const stage = await pixels(`data:image/png;base64,${live}`, false);
        const difference = async (flip) => {
          const other = await pixels(`data:image/jpeg;base64,${still}`, flip);
          return stage.reduce((sum, value, index) => sum + Math.abs(value - other[index]), 0) / stage.length;
        };
        return [await difference(false), await difference(true)];
      },
      [shot, result.stillBase64],
    );
    check(upright * 2 < flipped, `still orientation (upright ${upright}, flipped ${flipped})`);
    // Moving to another step: the elements must describe it, not the first line.
    const jump = { scene: "talk", step: "s3" };
    const jumped = await page.evaluate(async ({ scene, step }) => {
      const frame = document.querySelector("iframe");
      const ask = (seq) =>
        new Promise((resolve) => {
          const listen = (event) => {
            if (event.data?.seq !== seq) return;
            window.removeEventListener("message", listen);
            resolve(event.data);
          };
          window.addEventListener("message", listen);
          frame.contentWindow.postMessage({ type: "vn-preview-visual", op: "elements", seq }, "*");
        });
      frame.contentWindow.postMessage({ type: "show_state", scene, step, still: true }, "*");
      for (let seq = 5000; ; seq += 1) {
        const answer = await ask(seq);
        if (answer.scene === scene || seq === 5100) {
          const sprites = answer.elements.filter((element) => element.kind === "sprite");
          return { scene: answer.scene, step: answer.step_id, sprites: sprites.map((s) => [s.scene_id, s.step_id]) };
        }
      }
    }, jump);
    check(
      jumped.scene === jump.scene &&
        jumped.step === jump.step &&
        jumped.sprites.length > 0 &&
        jumped.sprites.every(([scene, step]) => scene === "talk" && ["s1", "s2"].includes(step)),
      `elements after show_state: ${JSON.stringify(jumped)}`,
    );
    check(result.again.unchanged === true && result.unknown.error, "still answers");
    check(result.exitChoice.size > 1000 && result.exitChoice.key !== result.still.key && result.exitChoice.refused, "exit choice");
    check(result.screens.every(({ size }) => size > 1000 && size <= 120 * 1024), "screen stills");
    check(new Set(result.screens.map(({ key }) => key)).size === 10, "screen stills have keys of their own");
    const pause = result.screens.find(({ id }) => id === "pause").key;
    check(new Set([pause, ...result.themedKeys]).size === 3, "a still's own theme");
    check(result.badScreens.every(Boolean), "refused stills");
    check(result.hidden === true, "a still must keep the stage's hidden text");
  } finally {
    await context.close();
  }
}

// «Как видит игрок» in the editor (#hmr64dus): a still frame of a zones moment
// takes the player's mouse and keys only with `show_state … play: true`. Runs
// the real wasm player through vn_preview.js, as the native editor does.
async function runHotspotsPlaySmoke(browser) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = await context.newPage();
  activePage = page;
  try {
    await page.goto(`http://127.0.0.1:${PORT}/demo-zones/`);
    await page.evaluate(({ scene, step }) => {
      document.body.innerHTML = "";
      const frame = document.createElement("iframe");
      frame.src = `/demo-zones/index.html?scene=${scene}&step=${step}&still=1&audio=0&visual_edit=1&debug_state=1`;
      frame.style.cssText = "position:fixed;left:0;top:0;border:0;width:1280px;height:720px";
      document.body.appendChild(frame);
    }, ZONES);
    const probe = () => page.evaluate(() => document.querySelector("iframe")?.contentWindow?.__VN_DEBUG_STATE__ ?? null);
    const until = async (predicate, what, timeoutMs = 20000) => {
      const started = Date.now();
      let last = null;
      while (Date.now() - started < timeoutMs) {
        last = await probe();
        if (last && predicate(last)) return last;
        await page.waitForTimeout(40);
      }
      throw new Error(`hotspots play: timed out waiting for ${what}; last state=${JSON.stringify(last)}`);
    };
    const settle = async () => {
      // A few frames of the player, inside the frame.
      await page.frameLocator("iframe").locator("#glcanvas").evaluate(
        () => new Promise((resolve) => { let n = 6; const tick = () => (--n <= 0 ? resolve() : requestAnimationFrame(tick)); requestAnimationFrame(tick); }),
      );
    };
    const centre = (r) => ({ x: Math.round((r.x + r.w / 2) * 1280), y: Math.round((r.y + r.h / 2) * 720) });
    const away = { x: 640, y: 700 };
    const ready = await until((s) => s.scene === ZONES.scene && s.step > 0, "the zones moment");
    const step = ready.step;

    // What the player tells the editor about zone clicks (#zaukrwkt).
    await page.evaluate(() => {
      window.__zoneVisits = [];
      window.addEventListener("message", (event) => {
        if (event.data?.type === "vn-preview-hotspot-visit") window.__zoneVisits.push(event.data);
      });
    });
    const zoneVisits = () => page.evaluate(() => window.__zoneVisits);

    // Without `play` the still is a picture (the editor's stage owns the input).
    const door = centre(ZONES.door);
    await page.mouse.move(door.x, door.y);
    await settle();
    await page.mouse.click(door.x, door.y);
    await settle();
    // Nothing pending: no zone hovers, none turns visited.
    const picture = await probe();
    if (picture.hotspots || picture.step !== step) {
      throw new Error(`hotspots play: a still without play reacted: ${JSON.stringify(picture)}`);
    }
    if ((await zoneVisits()).length) {
      throw new Error(`hotspots play: a still without play reported a zone click: ${JSON.stringify(await zoneVisits())}`);
    }

    // «Как видит игрок»: the editor focuses the frame and sends play.
    await page.mouse.move(away.x, away.y);
    await page.evaluate(({ scene, step }) => {
      const frame = document.querySelector("iframe");
      frame.focus();
      frame.contentWindow.postMessage({ type: "show_state", scene, step, still: true, play: true }, "*");
    }, ZONES);
    await settle();
    await page.mouse.move(door.x, door.y, { steps: 4 });
    await until((s) => s.hotspots?.hovered === "door" && s.hotspots?.tooltip === "Door", "hover → tooltip");
    await page.mouse.click(door.x, door.y);
    const visited = await until((s) => s.hotspots?.visited.includes("door"), "click → visited");
    if (visited.scene !== ZONES.scene || visited.step !== step) {
      throw new Error(`hotspots play: the click ran the zone's goto: ${JSON.stringify(visited)}`);
    }
    // The editor hears which zone, and that a manual step is complete: its
    // note says what the game would do.
    const started = Date.now();
    while (!(await zoneVisits()).length && Date.now() - started < 5000) await page.waitForTimeout(40);
    const [visit, ...more] = await zoneVisits();
    if (
      more.length ||
      visit?.scene !== ZONES.scene ||
      visit.hotspot_id !== "door" ||
      typeof visit.step !== "number" ||
      visit.view_id !== undefined ||
      visit.step_complete !== true ||
      visit.required_left !== 0
    ) {
      throw new Error(`hotspots play: the zone click report is wrong: ${JSON.stringify(await zoneVisits())}`);
    }
    // As in the game, the zone last pointed at keeps the keyboard focus.
    await page.mouse.move(away.x, away.y);
    await page.keyboard.down("Space");
    await until((s) => s.hotspots?.show_all === true, "Space → all zones");
    await page.keyboard.up("Space");
    await until((s) => s.hotspots?.show_all === false, "Space released");
    await page.keyboard.press("Tab");
    await until((s) => s.hotspots?.hovered === "sign" && s.hotspots?.tooltip === "Sign", "Tab → the next zone and its tooltip");
    await page.keyboard.press("h");
    await until((s) => s.hidden === true, "H hides the interface");
    await page.keyboard.press("h");
    await until((s) => s.hidden === false, "H shows it again");
    const after = await probe();
    if (after.scene !== ZONES.scene || after.step !== step) {
      throw new Error(`hotspots play: the still left its step: ${JSON.stringify(after)}`);
    }

    // The mode stays on while the artist types a zone's tooltip in the editor:
    // every edit sends a new still with play, and none may take the focus.
    await page.evaluate(({ scene, step }) => {
      const field = document.createElement("input");
      field.id = "zone-tooltip";
      field.style.cssText = "position:fixed;left:0;top:0;width:200px";
      field.addEventListener("input", () => {
        document.querySelector("iframe").contentWindow.postMessage(
          { type: "show_state", scene, step, still: true, play: true },
          "*",
        );
      });
      document.body.appendChild(field);
      field.focus();
    }, ZONES);
    for (const letters of ["Do", "or"]) {
      await page.keyboard.type(letters);
      await settle();
    }
    const typed = await page.evaluate(() => ({
      value: document.getElementById("zone-tooltip").value,
      focused: document.activeElement?.id ?? document.activeElement?.tagName,
    }));
    if (typed.value !== "Door" || typed.focused !== "zone-tooltip") {
      throw new Error(`hotspots play: a still with play took the focus from the editor's field: ${JSON.stringify(typed)}`);
    }
  } finally {
    activePage = null;
    await context.close();
  }
}

/** Compares a picture the player made with a picture of the page, both scaled to
 * the player's size: how far they are on average (0..255), the same with the
 * player's picture upside down, the share of clearly different pixels, and how
 * many colours the player's picture has. */
function comparePictures(page, made, shown) {
  return page.evaluate(
    async ([madeUrl, shownUrl]) => {
      const load = async (url) => {
        const image = new Image();
        image.src = url;
        await image.decode();
        return image;
      };
      const madeImage = await load(madeUrl);
      const shownImage = await load(shownUrl);
      const { naturalWidth: width, naturalHeight: height } = madeImage;
      const pixels = (image) => {
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext("2d");
        context.imageSmoothingQuality = "high";
        context.drawImage(image, 0, 0, width, height);
        return context.getImageData(0, 0, width, height).data;
      };
      const a = pixels(madeImage);
      const b = pixels(shownImage);
      const colours = new Set();
      let sum = 0;
      let flippedSum = 0;
      let far = 0;
      let clear = 0;
      for (let y = 0; y < height; y++) {
        for (let x = 0; x < width; x++) {
          const at = (y * width + x) * 4;
          const mirror = ((height - 1 - y) * width + x) * 4;
          colours.add((a[at] << 16) | (a[at + 1] << 8) | a[at + 2]);
          if (a[at + 3] !== 255) clear++;
          let worst = 0;
          for (let c = 0; c < 3; c++) {
            const diff = Math.abs(a[at + c] - b[at + c]);
            sum += diff;
            flippedSum += Math.abs(a[mirror + c] - b[at + c]);
            worst = Math.max(worst, diff);
          }
          if (worst > 60) far++;
        }
      }
      const count = width * height;
      return {
        width,
        height,
        colours: colours.size,
        diff: sum / (count * 3),
        flippedDiff: flippedSum / (count * 3),
        far: far / count,
        clear,
      };
    },
    [made, shown],
  );
}

const pngUrl = (bytes) => `data:image/png;base64,${bytes.toString("base64")}`;

/** The player's picture shows the same frame as the page: not one flat colour,
 * the right way up, without a menu or message over it. */
async function assertShowsFrame(page, made, shown, what) {
  const result = await comparePictures(page, made, pngUrl(shown));
  const text = JSON.stringify(result);
  if (result.colours < 50) throw new Error(`${what}: the picture is blank: ${text}`);
  if (result.flippedDiff < result.diff * 2) throw new Error(`${what}: the picture is upside down: ${text}`);
  if (result.diff > 6 || result.far > 0.02) throw new Error(`${what}: the picture is not the frame on show: ${text}`);
  if (result.clear > 0) throw new Error(`${what}: the picture has see-through pixels: ${text}`);
  console.log(`   ${what}: ${text}`);
  return result;
}

/** The pictures of the save slots (F5, the save menu, the auto-save) and the S
 * screenshot show the game (#rtwpmpqc). `scale` is the screen's pixel density. */
async function runSavePicturesSmoke(browser, consoleErrors, scale) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: scale,
    acceptDownloads: true,
  });
  const page = await context.newPage();
  page.on("console", (message) => {
    if (message.type() === "error" || /glBindTexture/i.test(message.text())) {
      consoleErrors.push(`${message.type()}: ${message.text()}`);
    }
  });
  page.on("pageerror", (error) => consoleErrors.push(`pageerror: ${error.message}`));
  activePage = page;
  const at = `x${scale}`;
  /** A slot's picture once it is written; `old` is the one to be replaced. */
  const thumb = async (slot, old = null) => {
    const handle = await page.waitForFunction(
      ([ending, before]) => {
        const key = Object.keys(localStorage).find((name) => name.endsWith(ending));
        const value = key && localStorage.getItem(key);
        return value && value !== before ? value : null;
      },
      [`:${slot}.thumb`, old],
    );
    const text = await handle.jsonValue();
    const bytes = Buffer.from(text, "base64").length;
    if (bytes > 32 * 1024) throw new Error(`${slot}: the picture takes ${bytes} bytes, over 32 KB`);
    return { text, url: `data:image/jpeg;base64,${text}` };
  };
  /** The page once nothing moves on it: two pictures in a row are the same but
   * for the pulse of the continue arrow. */
  const settled = async () => {
    let last = await page.screenshot();
    for (let i = 0; i < 60; i++) {
      await frames(page, 4);
      const next = await page.screenshot();
      const { far, diff } = await comparePictures(page, pngUrl(last), pngUrl(next));
      if (far < 0.001 && diff < 0.05) return next;
      last = next;
    }
    throw new Error("the page never came to rest");
  };
  try {
    await page.goto(`http://127.0.0.1:${PORT}/demo/?scene=rooftop&debug_state=1`);
    const first = await waitState(page, (state) => state.screen === "story", "story for the save pictures");
    const line = await settled();

    const download = page.waitForEvent("download");
    await page.keyboard.press("S");
    const file = await (await download).path();
    const shot = await assertShowsFrame(page, pngUrl(fs.readFileSync(file)), line, `S screenshot ${at}`);
    if (shot.width !== 1280 * scale || shot.height !== 720 * scale) {
      throw new Error(`S screenshot ${at}: ${shot.width}x${shot.height}, not the whole frame`);
    }

    await press(page, "F5");
    await assertShowsFrame(page, (await thumb("quick")).url, line, `F5 slot ${at}`);

    await press(page, "Escape");
    await waitState(page, (state) => state.screen === "pause", "pause before saving");
    await selectLabel(page, ["Сохранить", "Save"], "Save");
    await press(page, "Enter");
    await waitState(page, (state) => state.screen === "save", "Save screen");
    await press(page, "Enter");
    await assertShowsFrame(page, (await thumb("slot_01")).url, line, `save menu slot ${at}`);
    for (let i = 0; i < 4; i++) {
      const state = await page.evaluate(() => window.__VN_DEBUG_STATE__);
      if (state.screen === "story") break;
      await press(page, "Escape");
    }
    const back = await waitState(page, (state) => state.screen === "story", "story after saving");
    if (back.step !== first.step) throw new Error("saving moved the story");

    // The auto-save writes on the way into the next scene.
    await advanceUntil(page, (state) => state.screen === "choice", "rooftop choice before the auto-save");
    await selectLabel(page, ["Say hello"], "Say hello choice");
    const before = await page.evaluate(() => {
      const key = Object.keys(localStorage).find((name) => name.endsWith(":auto.thumb"));
      return key ? localStorage.getItem(key) : null;
    });
    await press(page, "Enter");
    await waitState(page, (state) => state.screen === "story" && state.scene === "talk", "talk after the auto-save");
    const auto = await thumb("auto", before);
    // The line types out and an achievement message goes away meanwhile.
    let shown = await page.screenshot();
    const deadline = Date.now() + 10000;
    while (Date.now() < deadline && (await comparePictures(page, auto.url, pngUrl(shown))).far > 0.005) {
      await frames(page, 10);
      shown = await page.screenshot();
    }
    await assertShowsFrame(page, auto.url, shown, `auto-save slot ${at}`);
  } catch (error) {
    await shotOnFailure(page, `save-pictures-${at}`);
    throw error;
  } finally {
    activePage = null;
    await context.close();
  }
}

/** The loading screen of a game as its player sees it: every phase and both
 * kinds of failure, in the language of the story (#ypncgdhg). `shots`: a folder
 * for pictures of each. */
const LOADING = {
  ru: {
    before: "Загрузка…",
    bundle: /^Загрузка игры · (\d+,\d МБ|\d+% · \d+,\d МБ \/ \d+,\d МБ)$/,
    wasm: /^Подготовка игры · (\d+,\d МБ|\d+% · \d+,\d МБ \/ \d+,\d МБ)$/,
    missing: "Не удалось загрузить игру. Проверьте интернет и нажмите «Обновить страницу». (HTTP 404)",
    offline: "Не удалось загрузить игру. Проверьте интернет и нажмите «Обновить страницу».",
    damaged: "Игра не запускается: её файлы повреждены или скачались не полностью. Автору: экспортируйте игру из VN-Maker ещё раз.",
    reload: "Обновить страницу",
  },
  en: {
    before: "Loading…",
    bundle: /^Downloading the game · (\d+\.\d MB loaded|\d+% · \d+\.\d MB \/ \d+\.\d MB)$/,
    wasm: /^Preparing the game · (\d+\.\d MB loaded|\d+% · \d+\.\d MB \/ \d+\.\d MB)$/,
    missing: "Couldn't load the game. Check your connection and press Reload. (HTTP 404)",
    offline: "Couldn't load the game. Check your connection and press Reload.",
    damaged: "This game can’t start because its files are damaged or incomplete. Export it again from VN-Maker.",
    reload: "Reload",
  },
};

async function runLoadingScreenSmoke(browser, shots = process.env.VN_SMOKE_LOADING_SHOTS) {
  const check = (ok, what) => {
    if (!ok) throw new Error(`loading screen: ${what}`);
  };
  for (const [lang, words] of Object.entries(LOADING)) {
    const page = await browser.newPage({ viewport: { width: 960, height: 540 } });
    const url = `http://127.0.0.1:${PORT}/story-${lang}/index.html`;
    const status = page.locator("#vn-loading-status");
    const failed = page.locator("#vn-loading-error");
    const shot = async (name) => {
      if (shots) await page.screenshot({ path: path.join(shots, `loading-${name}-${lang}.png`) });
    };
    /** Opens the game with one file answered by `answer`, held until released. */
    const open = async (file, answer) => {
      let release;
      const held = new Promise((resolve) => (release = resolve));
      await page.unrouteAll({ behavior: "ignoreErrors" });
      await page.route(`**/story-${lang}/${file}`, async (route) => {
        await held;
        await answer(route).catch(() => {});
      });
      await page.goto(url, { waitUntil: "commit" });
      return release;
    };
    const go = (route) => route.continue();

    // Before the bigger scripts have arrived there is no English either.
    let release = await open("mq_js_bundle.js", go);
    await status.filter({ hasText: words.before }).waitFor();
    check((await page.locator("html").getAttribute("lang")) === lang, `${lang}: lang of the page`);
    await shot("0-before");
    release();
    for (const [file, phase] of [["game.vnb", "bundle"], ["vn-player.wasm", "wasm"]]) {
      release = await open(file, go);
      await status.filter({ hasText: words[phase] }).waitFor();
      await shot(phase === "bundle" ? "1-bundle" : "2-wasm");
      release();
    }
    await page.locator("#vn-loading").waitFor({ state: "hidden" });

    const missing = (route) => route.fulfill({ status: 404, body: "" });
    const damaged = (route) => route.fulfill({ status: 200, body: "not a game" });
    for (const [file, answer, kind] of [
      ["game.vnb", missing, "missing"],
      ["vn-player.wasm", missing, "missing"],
      ["vn-player.wasm", (route) => route.abort(), "offline"],
      ["game.vnb", (route) => route.abort(), "offline"],
      ["game.vnb", damaged, "damaged"],
    ]) {
      (await open(file, answer))();
      await failed.filter({ hasText: /\S/ }).waitFor();
      const said = await failed.textContent();
      check(said === words[kind], `${lang} ${file} ${kind}: ${said}`);
      const reload = page.locator("#vn-loading-reload");
      check((await reload.isVisible()) && (await reload.textContent()) === words.reload, `${lang}: the button`);
      await shot(`3-${kind}`);
      if (kind === "offline") check(!(await status.isVisible()), `${lang}: progress is still there`);
    }
    // The editor's previews name their own language.
    release = await open("game.vnb", go);
    await page.goto(`${url}?lang=${lang === "ru" ? "en" : "ru"}`, { waitUntil: "commit" });
    await status.filter({ hasText: LOADING[lang === "ru" ? "en" : "ru"].bundle }).waitFor();
    release();
    await page.close();
  }
}

/** The editor's preview stops drawing a picture that stands still, and nothing
 * else (#tf3x9mm5). Frames are counted as the browser draws them. */
async function runStillPictureSmoke(browser, consoleErrors) {
  /** A page with a storage of its own: a save in one is not on another's picture. */
  const openIn = async (contexts, address) => {
    const context = await browser.newContext({ viewport: { width: 640, height: 360 } });
    contexts.push(context);
    await context.addInitScript(() => {
      const request = window.requestAnimationFrame.bind(window);
      window.drawn = 0;
      /** Told of every frame once it is drawn. */
      window.onDrawn = null;
      window.requestAnimationFrame = (callback) => request((time) => { window.drawn++; callback(time); window.onDrawn?.(); });
      /** The picture just drawn, as one number. Only from `onDrawn`. */
      window.pictureNow = (x = 0, y = 0, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight) => {
        const pixels = new Uint8Array(w * h * 4);
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
        gl.readPixels(x, y, w, h, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
        return pixels.reduce((hash, byte) => (Math.imul(hash, 31) + byte) | 0, 7);
      };
    });
    const page = await context.newPage();
    activePage = page;
    page.on("console", (message) => {
      if (message.type() === "error" || /glBindTexture|changed by itself/i.test(message.text())) consoleErrors.push(`${address}: ${message.text()}`);
    });
    page.on("pageerror", (error) => consoleErrors.push(`${address}: pageerror: ${error.message}`));
    await page.goto(`http://127.0.0.1:${PORT}/${address}`);
    await page.locator("#vn-loading").waitFor({ state: "hidden" });
    return page;
  };
  /** Browser frames in the next `ms`, timed by the page. */
  const drawn = (page, ms) => page.evaluate((ms) => new Promise((resolve) => {
    const [from, at] = [window.drawn, performance.now()];
    setTimeout(() => resolve((window.drawn - from) / ((performance.now() - at) / 1000)), ms);
  }), ms);
  const check = (ok, what) => { if (!ok) throw new Error(`still picture: ${what}`); };
  /** Moving pictures get far more than this a second, also on a slow machine. */
  const LIVE = 5;
  const STOPPED = 2.5;
  const live = async (page, ms, what) => {
    const rate = await drawn(page, ms);
    check(rate > LIVE, `${what}: only ${rate.toFixed(1)} frames a second`);
  };
  const stops = async (page, what, seconds = 15) => {
    let rate = Infinity;
    for (let i = 0; i < seconds && rate > STOPPED; i++) rate = await drawn(page, 1000);
    check(rate <= STOPPED, `${what}: still ${rate.toFixed(1)} frames a second`);
  };
  /** A preview that has stopped shows what the editor sends in its next frame. */
  const shownAtOnce = async (page, state, what) => {
    const { shown, ms } = await page.evaluate((state) => new Promise((resolve) => {
      let [old, sent] = [null, 0];
      window.onDrawn = () => {
        const picture = window.pictureNow();
        if (sent) {
          window.onDrawn = null;
          resolve({ shown: picture !== old, ms: performance.now() - sent });
        } else if (old === null) {
          old = picture;
          setTimeout(() => {
            sent = performance.now();
            window.postMessage({ type: "show_state", still: true, ...state }, "*");
          }, 400);
        }
      };
    }), state);
    check(shown, `${what} is not on the first frame after it`);
    check(ms < 400, `${what} waited ${Math.round(ms)} ms`);
  };
  const same = async (page, picture) => Buffer.compare(await page.screenshot(), picture) === 0;
  const until = async (ready, what, ms = 10000) => {
    for (const end = Date.now() + ms; Date.now() < end; ) if (await ready()) return;
    throw new Error(`still picture: ${what}`);
  };
  const scene = `scene=${ZONES.scene}`;
  const parts = [
    // The game itself is left alone.
    async (open) => {
      const page = await open("demo/?debug_state=1");
      await waitState(page, (state) => state.screen === "splash", "splash");
      await page.keyboard.press("Enter");
      await waitState(page, (state) => state.screen === "title", "title");
      for (let i = 0; i < 3; i++) await live(page, 1000, "the title of an exported game");
    },
    // The editor's stage: an edit and a new size are drawn at once.
    async (open) => {
      const page = await open(`demo/?${scene}&step=s4&still=1&audio=0`);
      await stops(page, "a still");
      const before = await page.screenshot();
      check(await same(page, before), "a still that stands is not the same picture");
      await shownAtOnce(page, { scene: ZONES.scene, step: "s5" }, "an edit");
      await until(async () => !(await same(page, before)), "an edit is not on the picture");
      await stops(page, "a still after an edit");
      const edited = await page.screenshot();
      const fresh = await open(`demo/?${scene}&step=s5&still=1&audio=0`);
      await stops(fresh, "a fresh still");
      check(await same(fresh, edited), "the edited still differs from a fresh one");
      const resized = page.evaluate(() => new Promise((resolve) => {
        window.addEventListener("resize", () => {
          const from = window.drawn;
          setTimeout(() => resolve(window.drawn - from), 250);
        }, { once: true });
      }));
      await page.setViewportSize({ width: 800, height: 450 });
      check((await resized) >= 1, "a new size waited for the once-a-second frame");
      await stops(page, "a still after a new size");
      // The frames stopped on the finished picture: more of them add nothing.
      const wide = await page.screenshot();
      for (let i = 0; i < 10; i++) await page.mouse.move(300 + i, 40);
      await drawn(page, 500);
      check(await same(page, wide), "the frames stopped before a new size was drawn whole");
    },
    // A scene without a background opens on the one it is reached from, also
    // from its middle (still_lead_in_version 2).
    async (open) => {
      const address = (lead) => `demo/?scene=talk&step=s3&still=1&audio=0&lead_in=${encodeURIComponent(lead)}`;
      const page = await open(address("hallway"));
      await stops(page, "a scene reached from the hallway");
      await shownAtOnce(page, { scene: "talk", step: "s3", lead_in: ["rooftop:s4"] }, "another way into the scene");
      await stops(page, "a scene reached from the rooftop");
      const fresh = await open(address("rooftop:s4"));
      await stops(fresh, "a fresh still of the scene");
      check(await same(fresh, await page.screenshot()), "another way into the scene differs from a fresh still");
    },
    // "Play from here": a line is typed after a long stop as after a short one.
    async (open) => {
      const page = await open(`demo/?${scene}&step=s4&debug_state=1`);
      await waitState(page, (state) => state.screen === "story", "the first line");
      await stops(page, "a read line");
      await page.evaluate(() => new Promise((resolve) => { setTimeout(resolve, 3000); }));
      await page.mouse.click(320, 100);
      for (let i = 0; i < 2; i++) await live(page, 1000, "typing after a stop");
      await stops(page, "a long line that has been read", 30);
    },
    // The stop is no time: a transition after it runs from its beginning.
    async (open) => {
      const page = await open("demo-zones/?scene=slow_fade&debug_state=1");
      await waitState(page, (state) => state.screen === "story", "the line before a fade");
      await stops(page, "the line before a fade");
      const lasted = await page.evaluate(() => new Promise((resolve) => {
        const canvas = document.getElementById("glcanvas");
        const before = window.drawn;
        let clicked = 0;
        let last = 0;
        let seen = 0;
        const timer = setInterval(() => {
          // Late after the once-a-second frame, when the last one is oldest.
          if (!clicked && window.drawn > before) {
            clicked = Infinity;
            setTimeout(() => {
              clicked = last = performance.now();
              seen = window.drawn;
              for (const type of ["mousedown", "mouseup"]) canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 320, clientY: 60 }));
            }, 850);
          }
          if (!last) return;
          if (window.drawn !== seen) [seen, last] = [window.drawn, performance.now()];
          if (performance.now() - last > 700) {
            clearInterval(timer);
            resolve(last - clicked);
          }
        }, 10);
      }));
      check(lasted > SLOW_FADE_MS, `a fade of ${SLOW_FADE_MS} ms took ${Math.round(lasted)} ms after a stop`);
    },
    // A message goes away by itself, and Auto goes on by itself.
    async (open) => {
      const page = await open(`demo/?${scene}&step=s4&debug_state=1`);
      await waitState(page, (state) => state.screen === "story", "the first line");
      await stops(page, "a read line");
      const before = await page.screenshot();
      await page.keyboard.press("F5");
      await until(async () => !(await same(page, before)), "no message about the save");
      await stops(page, "a read line after a message");
      // Quick load is on now, so the picture is not the one before the save.
      const after = await page.screenshot();
      await drawn(page, 1500);
      check(await same(page, after), "the message was still there when the frames stopped");
      const { step } = await page.evaluate(() => window.__VN_DEBUG_STATE__);
      const asked = Date.now();
      await page.mouse.click(205, 334);
      await waitState(page, (state) => state.step > step, "Auto to go on by itself", 20000);
      // The wait is 2 s: neither cut by the stop before it nor stretched.
      const waited = Date.now() - asked;
      check(waited > 1800 && waited < 4000, `Auto waited ${waited} ms`);
    },
    // Under the game's window the preview rests in the middle of whatever moves,
    // and goes on from there.
    async (open) => {
      const page = await open("demo-zones/?scene=slow_fade&debug_state=1");
      await waitState(page, (state) => state.screen === "story", "the line before a fade");
      await stops(page, "the line before a fade");
      const fade = await page.evaluate((rested) => new Promise((resolve) => {
        const canvas = document.getElementById("glcanvas");
        const later = (ms) => new Promise((done) => { setTimeout(done, ms); });
        const rest = (rest) => window.postMessage({ type: "vn-preview-rest", rest }, "*");
        (async () => {
          for (const type of ["mousedown", "mouseup"]) canvas.dispatchEvent(new MouseEvent(type, { bubbles: true, clientX: 320, clientY: 60 }));
          const clicked = performance.now();
          let stood = clicked;
          window.onDrawn = () => { stood = performance.now(); };
          await later(200);
          rest(true);
          // The word itself wakes the preview for a moment, and a slow machine
          // shows the last of those frames late.
          for (let i = 0; i < 60 && (i < 10 || performance.now() - stood < 400); i++) await later(50);
          const from = window.drawn;
          const gone = stood - clicked;
          await later(rested);
          const meanwhile = window.drawn - from;
          rest(false);
          const again = performance.now();
          let [first, last] = [0, 0];
          window.onDrawn = () => { last = performance.now(); first ||= last - again; };
          do await later(50); while (!last || performance.now() - last < 900);
          resolve({ meanwhile, gone, first, went: last - again });
        })();
      }), 2 * SLOW_FADE_MS);
      check(fade.meanwhile === 0, `a resting preview drew ${fade.meanwhile} frames`);
      // A frame that nothing asked for would come after a second.
      check(fade.first < 800, `after the rest the first frame took ${Math.round(fade.first)} ms`);
      // One that ran under the rest is over at once.
      check(fade.went > SLOW_FADE_MS - fade.gone, `a fade went ${Math.round(fade.gone)} ms before the rest and ${Math.round(fade.went)} ms after it`);
    },
    async (open) => {
      const page = await open(`demo/?${scene}&step=s4&debug_state=1`);
      await waitState(page, (state) => state.screen === "story", "the first line");
      await stops(page, "a read line");
      const rest = (rest) => page.evaluate((rest) => window.postMessage({ type: "vn-preview-rest", rest }, "*"), rest);
      const before = await page.screenshot();
      await page.keyboard.press("F5");
      await until(async () => !(await same(page, before)), "no message about the save");
      await rest(true);
      await drawn(page, 5000);
      const message = await page.screenshot();
      await rest(false);
      await drawn(page, 200);
      const still = await page.screenshot();
      await stops(page, "a read line after a message");
      check(!(await same(page, still)) && !(await same(page, message)), "a message ran out while the preview rested");
    },
    // A preview that rests from its start gets ready and draws stills as ever.
    async (open) => {
      const page = await open("demo/");
      const run = (rested) => page.evaluate(async ({ scene, rested }) => {
        const later = (ms) => new Promise((done) => { setTimeout(done, ms); });
        const load = async (query) => {
          const frame = document.createElement("iframe");
          const heard = [];
          window.addEventListener("message", (event) => {
            if (event.source !== frame.contentWindow) return;
            heard.push(event.data);
            if (rested && event.data.type === "vn-preview-capabilities") frame.contentWindow.postMessage({ type: "vn-preview-rest", rest: true }, "*");
          });
          frame.src = `/demo-moves/index.html?${query}&still=1&audio=0&visual_edit=1`;
          frame.style.cssText = "position:fixed;inset:0;z-index:9;border:0;width:640px;height:360px";
          document.body.append(frame);
          const wait = async (ready, what) => {
            for (let i = 0; i < 400; i++, await later(50)) { const found = ready(); if (found) return found; }
            throw new Error(`${what} (${query}, resting: ${rested})`);
          };
          await wait(() => frame.contentDocument?.getElementById("vn-loading")?.hidden, "the page never got ready");
          return { frame, heard, wait };
        };
        const title = await load("screen=title");
        await title.wait(() => title.heard.some((data) => data.type === "vn-preview-ready"), "no vn-preview-ready");
        title.frame.remove();
        const stage = await load(`${scene}&step=s4`);
        const stills = [];
        for (const [seq, ask] of [{ scene: "rooftop", step: "s5" }, { screen: "settings", large: true }].entries()) {
          stage.frame.contentWindow.postMessage({ type: "vn-preview-moment-still", seq, ...ask }, "*");
          const answer = await stage.wait(() => stage.heard.find((data) => data.type === "vn-preview-moment-still-result" && data.seq === seq), "no still");
          stills.push([...new Uint8Array(answer.bytes ?? [])].join());
        }
        await later(500);
        for (let i = 0, last = -1; rested && i < 8 && last !== stage.frame.contentWindow.drawn; i++) {
          last = stage.frame.contentWindow.drawn;
          await later(400);
        }
        const from = stage.frame.contentWindow.drawn;
        await later(1500);
        const drawn = stage.frame.contentWindow.drawn - from;
        stage.frame.remove();
        return { stills, drawn };
      }, { scene, rested });
      const usual = await run(false);
      const rested = await run(true);
      check(usual.stills.every((bytes) => bytes.length > 1000), "no stills");
      check(JSON.stringify(usual.stills) === JSON.stringify(rested.stills), "stills of a resting preview differ");
      check(usual.drawn > LIVE, `the pulsing arrow was drawn ${usual.drawn} times`);
      check(rested.drawn === 0, `a preview resting from its start drew ${rested.drawn} frames`);
    },
    // What moves by itself never stops, though its picture may stand for a while.
    async (open) => {
      const page = await open(`demo-moves/?${scene}&step=s4&debug_state=1`);
      await waitState(page, (state) => state.screen === "story", "the line with a pulsing arrow");
      for (let i = 0; i < 4; i++) await live(page, 1000, "a pulsing arrow");
    },
    async (open) => {
      const page = await open("demo-moves/?scene=hallway&debug_state=1");
      await waitState(page, (state) => state.screen === "choice", "the choice over a slow picture");
      const first = await page.screenshot();
      for (let i = 0; i < 4; i++) await live(page, 1000, "a picture that changes once a second");
      await until(async () => !(await same(page, first)), "the slow picture stands");
    },
    async (open) => {
      const page = await open("demo-moves/?scene=talk&debug_state=1");
      await waitState(page, (state) => state.screen === "choice", "the choice over a blinking picture");
      // When the top corner of the picture changed, for three rounds.
      const changes = await page.evaluate(() => new Promise((resolve) => {
        const changes = [];
        let last = null;
        window.onDrawn = () => {
          const now = window.pictureNow(8, gl.drawingBufferHeight - 16, 8, 8);
          if (now !== last && last !== null) changes.push(performance.now());
          last = now;
          if (changes.length >= 6) resolve(changes);
        };
        setTimeout(() => resolve(changes), 20000);
      }));
      const lengths = changes.slice(1).map((at, i) => Math.round(at - changes[i]));
      // From the first change: shut, open, shut, open, shut.
      check(lengths.length === 5 && lengths.every((ms, i) => (i % 2 ? ms > 2700 && ms < 4000 : ms > 30 && ms < 500)), `a blink of ${BLINK_MS} ms came as ${lengths}`);
    },
    async (open) => {
      const page = await open("demo-moves/?screen=extras&tab=credits&still=1&audio=0");
      await live(page, 1000, "credits before they move");
      const first = await page.screenshot();
      for (let i = 0; i < 3; i++) await live(page, 1000, "credits that scroll");
      check(!(await same(page, first)), "the credits stand");
    },
  ];
  // Without a graphics card every moving page takes cores of its own, and
  // these parts are timed: a small machine gets them one by one.
  const lanes = Math.max(1, Math.floor(os.availableParallelism() / 6));
  await Promise.all(Array.from({ length: lanes }, async () => {
    for (let part = parts.shift(); part; part = parts.shift()) {
      const contexts = [];
      await part((address) => openIn(contexts, address));
      await Promise.all(contexts.map((context) => context.close()));
    }
  }));
}

async function main() {
  prepare();
  const server = await serve(WORK);
  PORT = server.address().port;
  if (REQUESTED_PORT === 0) console.log(`using free port ${PORT}`);
  const browser = await chromium.launch({
    args: [
      "--use-gl=angle",
      "--use-angle=swiftshader",
      "--enable-unsafe-swiftshader",
      "--ignore-gpu-blocklist",
      "--autoplay-policy=no-user-gesture-required",
    ],
  });
  const consoleErrors = [];
  try {
    await runLoadingScreenSmoke(browser);
    console.log("ok: the loading screen and its errors speak the language of the story (ru, en)");
    await runNormal(browser, consoleErrors);
    console.log("ok: normal demo path (splash/title/story/choices/end, pause, settings, extras jukebox, help, F5/F9, H, Alt+Enter)");
    await runSavePicturesSmoke(browser, consoleErrors, 1);
    await runSavePicturesSmoke(browser, consoleErrors, 2);
    console.log("ok: slot pictures (F5, save menu, auto-save) and the S screenshot show the game, also on a dense screen");
    await runAdv(browser, consoleErrors);
    console.log("ok: ADV drawer path (Q open/close, H)");
    await runQuestionSmoke(browser, consoleErrors);
    console.log("ok: the line stays beside the answers (its box, its quick menu, the answers under the mouse, the editor's stage)");
    await runExportNoVisualAnswer(browser);
    console.log("ok: without visual_edit=1 no visual_query capability and no answers");
    await runVisualEditSmoke(browser);
    console.log("ok: with visual_edit=1 capability is declared and visual query is answered");
    await runStageSmoke(browser);
    console.log("ok: stage (story elements, live patches, text metrics, font bytes, moment stills)");
    await runMenuPreviewSwapSmoke(browser);
    console.log("ok: menu previews stay drawn across swaps and card switches (Title/Settings)");
    await runStorySwapSmoke(browser);
    console.log("ok: a theme taken in place keeps the story on show (In game, Pause, History, a moment)");
    await runHotspotsPlaySmoke(browser);
    console.log("ok: «Как видит игрок» on a zones still (hover tooltip, click visited without its action and reported to the editor, Space, Tab, H, typing in the editor keeps its focus)");
    await runStillPictureSmoke(browser, consoleErrors);
    console.log("ok: a preview that stands still stops drawing; edits, input, typing, Auto, messages, live pictures and credits go on; an exported game draws as before");
    if (consoleErrors.length > 0) {
      throw new Error(`console errors / glBindTexture warnings:\n${consoleErrors.join("\n")}`);
    }
    if (failures.length > 0) throw new Error(failures.join("\n"));
    console.log("ok: web player smoke passed (0 console errors, no glBindTexture warnings)");
  } catch (error) {
    if (activePage) await shotOnFailure(activePage, "run");
    console.error(`web player smoke failed: ${error.message}`);
    if (consoleErrors.length > 0) console.error(consoleErrors.join("\n"));
    fs.writeFileSync(
      path.join(WORK, "failure.log"),
      `${error.stack || error.message}\n\nconsole:\n${consoleErrors.join("\n")}\n`,
    );
    process.exitCode = 1;
  } finally {
    await browser.close();
    server.close();
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
