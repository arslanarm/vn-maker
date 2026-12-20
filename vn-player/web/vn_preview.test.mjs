import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

/** Load the bridge into a stub page and return its message handler and wasm imports. */
function load(search) {
  const listeners = [];
  const env = {};
  const wasm_memory = { buffer: new ArrayBuffer(1 << 16) };
  const window = {
    location: { search, origin: "null" },
    addEventListener: (type, listener) => type === "message" && listeners.push(listener),
  };
  vm.runInNewContext(readFileSync(new URL("./vn_preview.js", import.meta.url), "utf8"), {
    window,
    document: { referrer: "" },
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
