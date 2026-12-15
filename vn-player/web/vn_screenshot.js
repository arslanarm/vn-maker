// Screenshot download bridge for the macroquad wasm build.
//
// The player encodes a full-frame PNG in Rust and calls this plugin with the
// file name and PNG bytes in wasm memory. We copy the bytes, trigger a normal
// browser download through Blob + <a download>, and return 0 on success or -1
// when the browser refuses (the player then shows its failure toast).
miniquad_add_plugin({
  register_plugin: function (importObject) {
    importObject.env.vn_screenshot_download = function (
      namePtr,
      nameLen,
      bytesPtr,
      bytesLen
    ) {
      try {
        const name = UTF8ToString(namePtr, nameLen) || "screenshot.png";
        const bytes = new Uint8Array(wasm_memory.buffer, bytesPtr, bytesLen).slice();
        const blob = new Blob([bytes], { type: "image/png" });
        const url = URL.createObjectURL(blob);
        const link = document.createElement("a");
        link.href = url;
        link.download = name;
        link.style.display = "none";
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 1000);
        return 0;
      } catch (e) {
        return -1;
      }
    };
  },
  name: "vn_screenshot",
  version: 1,
});
