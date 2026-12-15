// Tiny localStorage bridge for the macroquad wasm build.
//
// macroquad/miniquad has no built-in persistent storage. `quad-storage`'s JS
// glue does not match macroquad 0.4.16's bundle, so the player uses this small
// plugin. Strings cross as raw UTF-8 pointers into wasm memory.
//
// `vn_local_len` lets Rust allocate exactly the right buffer (no fixed 8 KB
// cap). `vn_local_set` returns 0 on success and -1 when the browser rejects the
// write (quota exceeded, storage disabled). `vn_now_ms` is the wall clock for
// save timestamps.
//
// `UTF8ToString` and `wasm_memory` are globals defined by gl.js (the first,
// unwrapped part of mq_js_bundle.js). Load this file after mq_js_bundle.js and
// before `load("vn-player.wasm")`.
miniquad_add_plugin({
  register_plugin: function (importObject) {
    // UTF-8 byte length of the stored value, or -1 when the key is absent.
    importObject.env.vn_local_len = function (keyPtr, keyLen) {
      const key = UTF8ToString(keyPtr, keyLen);
      let value;
      try {
        value = localStorage.getItem(key);
      } catch (e) {
        return -1;
      }
      if (value === null) return -1;
      return new TextEncoder().encode(value).length;
    };

    // Read `key` into the wasm buffer. Returns the byte length written, or -1
    // on a missing key / too-small buffer.
    importObject.env.vn_local_get = function (keyPtr, keyLen, outPtr, outCap) {
      const key = UTF8ToString(keyPtr, keyLen);
      let value;
      try {
        value = localStorage.getItem(key);
      } catch (e) {
        return -1;
      }
      if (value === null) return -1;
      const bytes = new TextEncoder().encode(value);
      if (bytes.length > outCap) return -1;
      new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
      return bytes.length;
    };

    // Returns 0 on success, -1 on failure (e.g. QuotaExceededError).
    importObject.env.vn_local_set = function (keyPtr, keyLen, valPtr, valLen) {
      const key = UTF8ToString(keyPtr, keyLen);
      const value = UTF8ToString(valPtr, valLen);
      try {
        localStorage.setItem(key, value);
        return 0;
      } catch (e) {
        return -1;
      }
    };

    importObject.env.vn_now_ms = function () {
      return Date.now();
    };

    importObject.env.vn_touch_active = function () {
      return Date.now() - (window.__vnLastTouch || 0) < 200 ? 1 : 0;
    };
  },
  name: "vn_save",
  version: 1,
});

// Track recent touch input so the player can apply tap semantics (first tap
// hovers, second activates) instead of the desktop single-click path.
window.__vnLastTouch = 0;
for (const type of ["touchstart", "touchend", "touchcancel"]) {
  window.addEventListener(
    type,
    () => {
      window.__vnLastTouch = Date.now();
    },
    { capture: true, passive: true }
  );
}
