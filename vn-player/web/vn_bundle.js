// Streaming download of `game.vnb` + hand-off to the wasm player.
//
// The page fetches the bundle once with progress, keeps the bytes until the
// player (Rust) copies them into wasm memory through `vn_bundle_read`, then
// drops the JavaScript reference. Rust never fetches `game.vnb` itself, so
// there is no second network request and only the wasm copy remains in memory.
(function () {
  "use strict";

  var bytes = null;
  var error = null;

  function fetchBundle(options) {
    options = options || {};
    bytes = null;
    error = null;
    return fetch("game.vnb")
      .then(function (response) {
        if (!response.ok) {
          throw new Error(
            "Could not load game.vnb: HTTP " + response.status + (response.statusText ? " " + response.statusText : "")
          );
        }
        var total = window.VnLoader.contentLengthForProgress(
          response.headers.get("Content-Length"),
          response.headers.get("Content-Encoding")
        );
        if (!response.body || typeof response.body.getReader !== "function") {
          return response.arrayBuffer().then(function (buffer) {
            if (options.onProgress) options.onProgress(buffer.byteLength, total || buffer.byteLength);
            return buffer;
          });
        }
        var reader = response.body.getReader();
        var chunks = [];
        var loaded = 0;
        if (options.onProgress) options.onProgress(0, total);
        function pump() {
          return reader.read().then(function (result) {
            if (result.done) {
              var out = new Uint8Array(loaded);
              var offset = 0;
              for (var i = 0; i < chunks.length; i++) {
                out.set(chunks[i], offset);
                offset += chunks[i].length;
              }
              chunks = [];
              return out.buffer;
            }
            chunks.push(result.value);
            loaded += result.value.length;
            if (options.onProgress) options.onProgress(loaded, total);
            return pump();
          });
        }
        return pump();
      })
      .then(function (buffer) {
        bytes = new Uint8Array(buffer);
        return bytes;
      })
      .catch(function (cause) {
        error = cause && cause.message ? cause.message : String(cause);
        if (cause && typeof cause === "object") cause.vnDownload = true;
        throw cause;
      });
  }

  miniquad_add_plugin({
    register_plugin: function (importObject) {
      // Byte length of the downloaded bundle, or -1 when it is not available.
      importObject.env.vn_bundle_len = function () {
        return bytes ? bytes.length : -1;
      };
      // Copy the whole bundle into wasm memory, then drop the JS reference.
      importObject.env.vn_bundle_read = function (outPtr, outCap) {
        if (!bytes || outCap < bytes.length) return -1;
        new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
        var length = bytes.length;
        bytes = null;
        return length;
      };
      // The player calls this after presenting its first frame.
      importObject.env.vn_loader_ready = function () {
        if (typeof window.vnLoaderOnReady === "function") {
          try {
            window.vnLoaderOnReady();
          } catch (e) {}
        }
      };
      // The player hit a fatal error before its first frame: show it in the
      // overlay (with Reload) instead of leaving the loading screen at 100%.
      importObject.env.vn_loader_error = function (messagePtr, messageLen) {
        var message = UTF8ToString(messagePtr, messageLen);
        if (typeof window.vnLoaderShowError === "function") {
          try {
            window.vnLoaderShowError(message);
          } catch (e) {}
        }
      };
    },
    name: "vn_bundle",
    version: 1,
  });

  window.vnBundleFetch = fetchBundle;
  window.vnBundleError = function () {
    return error;
  };
})();
