import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** Load the bridge into a stub page and return its message handler and wasm imports. */
function load(search, canvas = null, frameFocus = { has: true }, player = {}) {
  const listeners = [];
  /** Listeners of everything else, by event type. */
  const others = {};
  const listen = (type, listener) => (others[type] ??= []).push(listener);
  const env = {};
  const wasm_memory = { buffer: new ArrayBuffer(1 << 16) };
  /** What the bridge posted to the editor (the parent window). */
  const posted = [];
  const window = {
    location: { search, origin: "null" },
    addEventListener: (type, listener) => (type === "message" ? listeners.push(listener) : listen(type, listener)),
    requestAnimationFrame: player.request ?? (() => 1),
    cancelAnimationFrame: player.cancel ?? (() => {}),
  };
  window.parent = { postMessage: (message) => posted.push(message) };
  vm.runInNewContext(readFileSync(new URL("./vn_preview.js", import.meta.url), "utf8"), {
    window,
    document: {
      referrer: "",
      activeElement: null,
      hasFocus: () => frameFocus.has,
      addEventListener: listen,
      getElementById: (id) => (id === "glcanvas" ? canvas : null),
    },
    URLSearchParams,
    TextEncoder,
    Uint8Array,
    URL,
    wasm_memory,
    UTF8ToString: (ptr, len) => new TextDecoder().decode(new Uint8Array(wasm_memory.buffer, ptr, len)),
    performance: player.performance ?? performance,
    console: player.console ?? console,
    setTimeout: player.setTimeout ?? setTimeout,
    clearTimeout: player.clearTimeout ?? clearTimeout,
    wasm_exports: player.exports,
    miniquad_add_plugin: (plugin) => plugin.register_plugin({ env }),
  });
  return {
    posted,
    window,
    fire: (type) => (others[type] ?? []).forEach((listener) => listener({ type })),
    /** The player calls `vn_preview_hotspot_visit` with this JSON. */
    visitHotspot(json) {
      const bytes = new TextEncoder().encode(json);
      new Uint8Array(wasm_memory.buffer).set(bytes, 0);
      env.vn_preview_hotspot_visit(0, bytes.length);
    },
    send: (data) => listeners.forEach((listener) => listener({ data, source: window.parent, origin: "null" })),
    read() {
      const length = env.vn_preview_swap_len();
      if (!length) return null;
      assert.equal(env.vn_preview_swap_read(0, length), length);
      return JSON.parse(new TextDecoder().decode(new Uint8Array(wasm_memory.buffer, 0, length)));
    },
    /** The next queued `show_state` request, as the player reads it. */
    still() {
      const length = env.vn_preview_request_len();
      if (!length) return null;
      assert.equal(env.vn_preview_request_read(0, length), length);
      return new TextDecoder().decode(new Uint8Array(wasm_memory.buffer, 0, length));
    },
  };
}

test("swap_project hands the screens to the player, so it needs no reload", () => {
  const page = load("?scene=start&still=1");
  page.send({ type: "swap_project", project_json: "{\"title\":\"Ж\"}", theme_json: "{}", screens_json: "{\"help\":[]}", asset_credits_json: "{\"groups\":[]}" });
  assert.deepEqual(page.read(), { project_json: "{\"title\":\"Ж\"}", theme_json: "{}", screens_json: "{\"help\":[]}", asset_credits_json: "{\"groups\":[]}" });
  assert.equal(page.read(), null);
});

test("swap_project without screens says so explicitly", () => {
  const page = load("?scene=start&still=1");
  page.send({ type: "swap_project", project_json: "{}" });
  assert.deepEqual(page.read(), { project_json: "{}", theme_json: "null", screens_json: "null", asset_credits_json: "null" });
});

test("show_state with play asks for «Как видит игрок» and focuses the game canvas (#hmr64dus)", () => {
  let focused = 0;
  const page = load("?scene=start&still=1", { focus: () => (focused += 1) });
  page.send({ type: "show_state", scene: "rooftop", step: "zones", still: true, play: true });
  assert.equal(page.still(), "?scene=rooftop&step=zones&still=1&audio=0&play=1");
  assert.equal(focused, 1, "keys reach macroquad only through the focused canvas");
  page.send({ type: "show_state", scene: "rooftop", step: "zones", still: true });
  assert.equal(page.still(), "?scene=rooftop&step=zones&still=1&audio=0");
  assert.equal(focused, 1);
});

test("a zone click in «Как видит игрок» is reported to the editor (#zaukrwkt)", () => {
  const visit = { scene: "rooftop", step: 2, hotspot_id: "door", step_complete: false, required_left: 1 };
  const page = load("?scene=start&still=1&visual_edit=1");
  page.visitHotspot(JSON.stringify(visit));
  // Objects from the page's realm: compare as plain JSON.
  const visits = JSON.parse(JSON.stringify(page.posted.filter((message) => message.type === "vn-preview-hotspot-visit")));
  assert.deepEqual(visits, [
    { ...visit, type: "vn-preview-hotspot-visit" },
  ]);
  // A plain exported game (no preview query) tells nobody.
  const game = load("");
  game.visitHotspot(JSON.stringify(visit));
  assert.equal(game.posted.length, 0);
});

test("show_state with play never takes the focus from the editor (#hmr64dus review)", () => {
  // The artist types a zone's tooltip with «Как видит игрок» on: each edit
  // sends a new still with play while the focus is in the editor's field.
  let focused = 0;
  const frameFocus = { has: false };
  const page = load("?scene=start&still=1", { focus: () => (focused += 1) }, frameFocus);
  for (let edit = 0; edit < 3; edit += 1) {
    page.send({ type: "show_state", scene: "rooftop", step: "zones", still: true, play: true });
    assert.equal(page.still(), "?scene=rooftop&step=zones&still=1&audio=0&play=1");
  }
  assert.equal(focused, 0, "a frame without focus leaves the editor's field focused");
  // The editor focuses the frame when the mode turns on: the canvas follows.
  frameFocus.has = true;
  page.send({ type: "show_state", scene: "rooftop", step: "zones", still: true, play: true });
  assert.equal(focused, 1);
});

/** The bridge with the player's frame loop, on a clock the test moves. */
function loop(search) {
  let now = 0;
  let next = 1;
  /** Frames asked of the browser and timers, by number. */
  const asked = new Map();
  const timers = new Map();
  const state = { needed: true, frames: 0, warnings: 0 };
  const page = load(search, null, { has: true }, {
    request: (callback) => (asked.set(next, callback), next++),
    cancel: (id) => asked.delete(id),
    setTimeout: (callback, ms) => (timers.set(next, { callback, at: now + ms }), next++),
    clearTimeout: (id) => timers.delete(id),
    performance: { now: () => now },
    console: { warn: () => state.warnings++ },
    exports: { vn_preview_frame_needed: (resting) => (state.needed && !resting ? 1 : 0) },
  });
  // As mq_js_bundle.js does it.
  let timeout = 0;
  page.window.animation = () => {
    state.frames++;
    if (timeout) page.window.cancelAnimationFrame(timeout);
    timeout = page.window.requestAnimationFrame(page.window.animation);
  };
  page.window.requestAnimationFrame(page.window.animation);
  return {
    ...page,
    state,
    asked,
    /** Lets `ms` pass, a browser frame every 16 ms. Returns the frames drawn. */
    run(ms) {
      const before = state.frames;
      for (const end = now + ms; now < end; ) {
        now += 16;
        for (const [id, timer] of [...timers]) if (timer.at <= now && timers.delete(id)) timer.callback();
        for (const [id, callback] of [...asked]) if (asked.delete(id)) callback(now);
        assert.ok(asked.size <= 1, "one frame at a time");
      }
      return state.frames - before;
    },
  };
}

test("a preview that needs no frames draws about one a second", () => {
  const page = loop("?scene=intro&still=1");
  assert.ok(page.run(1600) >= 95, "all frames while the player needs them");
  page.state.needed = false;
  page.run(400);
  const idle = page.run(10_000);
  assert.ok(idle >= 5 && idle <= 11, `${idle} frames in 10 s`);
  // What changed without a wake is seen by the check and drawn on.
  page.state.needed = true;
  page.run(1100);
  assert.ok(page.run(1600) >= 95);
});

test("a change nobody promised is told in a test build only", () => {
  for (const [search, warnings] of [["?scene=intro&debug_state=1", 1], ["?scene=intro", 0]]) {
    const page = loop(search);
    page.state.needed = false;
    page.run(3000);
    // Woken: the change was asked for.
    page.fire("pointermove");
    page.state.needed = true;
    page.run(500);
    page.state.needed = false;
    page.run(3000);
    assert.equal(page.state.warnings, 0);
    page.state.needed = true;
    page.run(3000);
    assert.equal(page.state.warnings, warnings);
  }
});

test("a message, input or a new size draws in the next frame", () => {
  const page = loop("?scene=intro&still=1");
  page.state.needed = false;
  const events = ["resize", "focus", "pointermove", "mousedown", "mouseup", "wheel", "keydown", "keyup", "touchstart", "mouseleave", "visibilitychange"];
  for (const wake of [() => page.send({ type: "show_state", scene: "intro" }), ...events.map((type) => () => page.fire(type))]) {
    page.run(1040);
    page.run(500);
    wake();
    assert.equal(page.run(16), 1, "drawn at once");
    // The queue of a player that reads nothing would keep it awake for good.
    while (page.still());
  }
});

test("frames go on while a request waits for the player", () => {
  const page = loop("?scene=intro&still=1");
  page.state.needed = false;
  page.run(2000);
  page.send({ type: "swap_project", project_json: "{}" });
  assert.ok(page.run(3200) >= 195);
  page.read();
  page.run(500);
  assert.ok(page.run(3200) <= 4);
});

test("a resting preview draws only what it is asked for, and goes on at once", () => {
  const page = loop("?scene=intro&debug_state=1");
  assert.ok(page.run(1600) >= 95);
  page.send({ type: "vn-preview-rest", rest: true });
  page.run(400);
  assert.equal(page.run(10_000), 0, "not even the check");
  page.send({ type: "show_state", scene: "intro" });
  assert.equal(page.run(16), 1);
  while (page.still());
  page.run(400);
  assert.equal(page.run(5000), 0);
  page.send({ type: "vn-preview-rest", rest: false });
  assert.equal(page.run(16), 1);
  assert.ok(page.run(1600) >= 95);
  assert.equal(page.state.warnings, 0);
});

test("waking a loop that runs asks for no second frame", () => {
  const page = loop("?scene=intro");
  for (let i = 0; i < 20; i++) page.fire("pointermove");
  assert.equal(page.run(160), 10);
});

test("an exported game's page keeps the browser's frames", () => {
  const request = () => 7;
  const page = load("?lang=en", null, { has: true }, { request });
  assert.equal(page.window.requestAnimationFrame, request);
});

test("another page script's frames are not held", () => {
  const page = loop("?scene=intro&still=1");
  page.state.needed = false;
  page.run(2000);
  let called = 0;
  page.window.requestAnimationFrame(() => called++);
  page.run(16);
  assert.equal(called, 1);
});
