import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** Load the bridge into a stub page and return its message handler and wasm imports. */
function load(search, canvas = null, frameFocus = { has: true }) {
  const listeners = [];
  const env = {};
  const wasm_memory = { buffer: new ArrayBuffer(1 << 16) };
  const window = {
    location: { search, origin: "null" },
    addEventListener: (type, listener) => type === "message" && listeners.push(listener),
  };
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
    performance,
    setTimeout,
    miniquad_add_plugin: (plugin) => plugin.register_plugin({ env }),
  });
  return {
    send: (data) => listeners.forEach((listener) => listener({ data })),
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
