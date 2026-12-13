// Tiny localStorage bridge for the macroquad wasm build.
//
// macroquad/miniquad has no built-in persistent storage. The `quad-storage`
// crate's JS glue does not match macroquad 0.4's bundle (it expects an older
// `js_object` helper), so the spike uses this ~30-line plugin instead. Strings
// cross as raw UTF-8 pointers into wasm memory; no extra JS-object crate.
//
// `UTF8ToString` and `wasm_memory` are globals defined by gl.js (the first,
// unwrapped part of mq_js_bundle.js). Load this file after mq_js_bundle.js and
// before `load("spike.wasm")`.
miniquad_add_plugin({
  register_plugin: function (importObject) {
    // Read `key` from localStorage into the wasm buffer. Returns the byte
    // length written, or -1 when the key is absent or the value does not fit.
    importObject.env.vn_local_get = function (keyPtr, keyLen, outPtr, outCap) {
      const key = UTF8ToString(keyPtr, keyLen);
      const value = localStorage.getItem(key);
      if (value === null) return -1;
      const bytes = new TextEncoder().encode(value);
      if (bytes.length > outCap) return -1;
      new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
      return bytes.length;
    };
    importObject.env.vn_local_set = function (keyPtr, keyLen, valPtr, valLen) {
      const key = UTF8ToString(keyPtr, keyLen);
      const value = UTF8ToString(valPtr, valLen);
      localStorage.setItem(key, value);
    };
  },
  name: "vn_save",
  version: 1,
});
