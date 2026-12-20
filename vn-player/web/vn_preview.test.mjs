import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** Load the bridge into a stub page and return its message handler and wasm imports. */
function load(search, canvas = null, frameFocus = { has: true }) {
  const listeners = [];
  const env = {};
  const wasm_memory = { buffer: new ArrayBuffer(1 << 16) };
  /** What the bridge posted to the editor (the parent window). */
  const posted = [];
  const window = {
    location: { search, origin: "null" },
    addEventListener: (type, listener) => type === "message" && listeners.push(listener),
  };
  window.parent = { postMessage: (message) => posted.push(message) };
  vm.runInNewContext(readFileSync(new URL("./vn_preview.js", import.meta.url), "utf8"), {
    window,
    document: {
      referrer: "",
      activeElement: null,
      hasFocus: () => frameFocus.has,
      getElementById: (id) => (id === "glcanvas" ? canvas : null),
    },
    URLSearchParams,
    TextEncoder,
    Uint8Array,
    URL,
    wasm_memory,
    UTF8ToString: (ptr, len) => new TextDecoder().decode(new Uint8Array(wasm_memory.buffer, ptr, len)),
    performance,
    setTimeout,
    miniquad_add_plugin: (plugin) => plugin.register_plugin({ env }),
  });
  return {
    posted,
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
