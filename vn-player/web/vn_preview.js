// Preview bridge for the editor's embedded player (wasm build).
//
// The player reads the `?scene=<id>` / `?step=<id>` query from this plugin and
// reports the end / stuck state back to the wrapper page:
//   postMessage({type:"vn-preview-stuck", scene}) / {type:"vn-preview-ended"}
//   / {type:"vn-preview-error", message} / {type:"vn-preview-audio-warning", message}
// plus window.__VN_PREVIEW_ON_STUCK?.(scene) / window.__VN_PREVIEW_ON_END?.()
// / window.__VN_PREVIEW_ON_ERROR?.(message) / window.__VN_PREVIEW_ON_AUDIO_WARNING?.(message).
//
// Load after mq_js_bundle.js and before the wasm. Plain exported games with no
// query string are unaffected. The notify helpers are also exposed on window so
// tests can drive the bridge without a stuck story.
(function () {
  function notifyStuck(scene) {
    var message = { type: "vn-preview-stuck", scene: scene };
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(message, "*");
      }
    } catch (e) {}
    try {
      if (typeof window.__VN_PREVIEW_ON_STUCK === "function") {
        window.__VN_PREVIEW_ON_STUCK(scene);
      }
    } catch (e) {}
  }

  function notifyEnd() {
    var message = { type: "vn-preview-ended" };
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(message, "*");
      }
    } catch (e) {}
    try {
      if (typeof window.__VN_PREVIEW_ON_END === "function") {
        window.__VN_PREVIEW_ON_END();
      }
    } catch (e) {}
  }

  function notifyError(message) {
    var payload = { type: "vn-preview-error", message: message };
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, "*");
      }
    } catch (e) {}
    try {
      if (typeof window.__VN_PREVIEW_ON_ERROR === "function") {
        window.__VN_PREVIEW_ON_ERROR(message);
      }
    } catch (e) {}
  }

  function notifyReady(screen) {
    var payload = { type: "vn-preview-ready", screen: screen };
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, "*");
      }
    } catch (e) {}
    try {
      if (typeof window.__VN_PREVIEW_ON_READY === "function") {
        window.__VN_PREVIEW_ON_READY(screen);
      }
    } catch (e) {}
  }

  function notifyAudioWarning(message, code, assetPath) {
    var payload = {
      type: "vn-preview-audio-warning",
      message: message,
      code: code || "",
      assetPath: assetPath || ""
    };
    try {
      if (window.parent && window.parent !== window) {
        window.parent.postMessage(payload, "*");
      }
    } catch (e) {}
    try {
      if (typeof window.__VN_PREVIEW_ON_AUDIO_WARNING === "function") {
        window.__VN_PREVIEW_ON_AUDIO_WARNING(message);
      }
    } catch (e) {}
  }

  // Still-frame protocol: {type:"show_state", scene, step?, still:true} queues a
  // new frame for the running wasm player (no page reload; the Rust runtime
  // polls the queue every frame). Messages are plain query strings.
  var pendingStill = [];
  var pendingSwaps = [];
  var IS_PREVIEW = /[?&](scene|still|step)=/.test(window.location.search);
  var VISUAL_EDIT = (function () {
    try {
      return new URLSearchParams(window.location.search).get("visual_edit") === "1";
    } catch (e) {
      return false;
    }
  })();
  var VISUAL_EXPECTED_ORIGIN = (function () {
    try {
      return document.referrer ? new URL(document.referrer).origin : "";
    } catch (e) {
      return "";
    }
  })();
  var pendingVisual = [];
  // Stage queues, indexed like `StageQueue` in preview.rs: live patches, moment
  // stills, font files. `visual_edit=1` + the parent origin check only. A still
  // may carry a whole theme, hence its larger limit.
  var STAGE_REQUESTS = {
    "vn-preview-live-patch": { queue: 0, limit: 65536, answer: "vn-preview-live-result" },
    "vn-preview-moment-still": { queue: 1, limit: 1048576, answer: "vn-preview-moment-still-result" },
    "vn-preview-font": { queue: 2, limit: 65536, answer: "vn-preview-font-result" },
    "vn-preview-scrub": { queue: 3, limit: 4096, answer: "vn-preview-scrub-result" }
  };
  var STAGE_QUEUE_LIMIT = 64;
  var pendingStage = [[], [], [], []];
  function postToEditor(payload, transfer) {
    if (!VISUAL_EDIT || !IS_PREVIEW || window.parent === window) return;
    try {
      window.parent.postMessage(payload, VISUAL_EXPECTED_ORIGIN || "*", transfer || []);
    } catch (e) {}
  }
  function queueStageRequest(data) {
    var kind = STAGE_REQUESTS[data.type];
    if (typeof data.seq !== "number" || !isFinite(data.seq)) return;
    // Every request gets an answer, also one that cannot be queued.
    function refuse(error) {
      postToEditor({ type: kind.answer, seq: data.seq, error: error });
    }
    var request = JSON.stringify(data);
    if (new TextEncoder().encode(request).length > kind.limit) {
      refuse("request is larger than " + kind.limit / 1024 + " KB");
    } else if (pendingStage[kind.queue].length >= STAGE_QUEUE_LIMIT) {
      refuse("too many queued requests");
    } else {
      pendingStage[kind.queue].push(request);
    }
  }
  function visualParentAllowed(event) {
    if (!VISUAL_EDIT || !IS_PREVIEW) return false;
    if (window.parent === window) return false;
    if (event.source !== window.parent) return false;
    if (VISUAL_EXPECTED_ORIGIN && event.origin !== VISUAL_EXPECTED_ORIGIN) return false;
    return true;
  }
  var DEBUG_STATE = (function () {
    try {
      var value = new URLSearchParams(window.location.search).get("debug_state");
      return value === "1" || value === "true";
    } catch (e) {
      return false;
    }
  })();
  window.__VN_DEBUG_STATE__ = null;
  window.__VN_DEBUG_STATE_LOG__ = [];
  function emitDebugState(ptr, len) {
    if (!DEBUG_STATE) return;
    try {
      var payload = JSON.parse(UTF8ToString(ptr, len));
      window.__VN_DEBUG_STATE__ = payload;
      window.__VN_DEBUG_STATE_LOG__.push(payload);
      if (window.__VN_DEBUG_STATE_LOG__.length > 200) window.__VN_DEBUG_STATE_LOG__.shift();
      if (window.parent && window.parent !== window) {
        var message = Object.assign({ type: "vn-debug-state" }, payload);
        window.parent.postMessage(message, "*");
      }
    } catch (e) {}
  }
  var SWAP_LIMIT = 8 * 1024 * 1024;
  function postCapabilities() {
    if (!IS_PREVIEW) return;
    try {
      if (window.parent && window.parent !== window) {
        var payload = { type: "vn-preview-capabilities", swap_project: true, max_swap_bytes: SWAP_LIMIT };
        // A swap keeps the stage, the line and the backlog on show
        // (swap_keeps_stage_version 1).
        payload.swap_keeps_stage = 1;
        // A `show` step may keep the character's layer (sprite_layer_version 1).
        payload.sprite_layer = 1;
        if (VISUAL_EDIT) {
          payload.visual_query = 1;
          // Editor v2 stage (preview-only, visual_edit=1).
          payload.text_overlay = 1;
          payload.live_patch = 1;
          payload.story_elements = 1;
          // 2: also whole screens, and any still with a theme of its own.
          payload.moment_stills = 2;
          // An answer measured on its button (`op: "choice_text"`).
          payload.choice_text = 1;
          // A caption measured on the scene (`game.dialogue.caption`,
          // caption_text_version 1).
          payload.caption_text = 1;
          // A step's effect part-way (`vn-preview-scrub`, effect_scrub_version 1).
          payload.effect_scrub = 1;
          // A scene change part-way (`vn-preview-scrub` with `to_scene`,
          // scene_transition_scrub_version 1).
          payload.scene_transition_scrub = 1;
          // A still opens on the stage the scenes leading in left (`lead_in`,
          // still_lead_in_version; 2: also from the middle of a scene).
          payload.still_lead_in = 2;
          // `show_state` with `play: true`: hotspots react as in the game
          // (still_play_version 1); 2: a zone click is reported as
          // `vn-preview-hotspot-visit` {scene, step, view_id?, hotspot_id,
          // step_complete, required_left}.
          payload.still_play = 2;
        }
        var target = VISUAL_EDIT && VISUAL_EXPECTED_ORIGIN ? VISUAL_EXPECTED_ORIGIN : "*";
        window.parent.postMessage(payload, target);
      }
    } catch (e) {}
  }
  // Drawing a picture that stands still costs CPU cores without a graphics
  // card, so the preview stops its frames when the player needs none
  // (`frame_need.rs`) and starts again at once when anything happens. Only
  // mq_js_bundle.js's own `animation` loop is held; an exported game's page
  // keeps the browser's functions untouched.
  var WAKE_MS = 300;
  // One frame now and then all the same: whatever woke nobody shows up by itself.
  var CHECK_MS = 1000;
  function holdStillFrames() {
    var request = window.requestAnimationFrame.bind(window);
    var cancel = window.cancelAnimationFrame.bind(window);
    var awakeUntil = 0;
    /** The loop's next frame: asked of the browser, or put off by a timer. */
    var frame = 0;
    var timer = 0;
    /** The frame being drawn is only the check: nothing asked for it. */
    var checking = false;
    /** The loop stands: with a timer for the check, or without one while resting. */
    var parked = false;
    /** Nobody sees the preview (the game's window is in use): the editor says so. */
    var resting = false;
    function queued() {
      return pendingStill.length || pendingSwaps.length || pendingVisual.length ||
        pendingStage.some(function (queue) { return queue.length; });
    }
    function needed() {
      var ask = typeof wasm_exports === "object" && wasm_exports && wasm_exports.vn_preview_frame_needed;
      // Asked every time: the player watches the picture from frame to frame.
      var player = typeof ask === "function" ? ask(resting ? 1 : 0) !== 0 : true;
      return player || queued() || performance.now() < awakeUntil;
    }
    function drop() {
      if (frame) cancel(frame);
      if (timer) clearTimeout(timer);
      frame = timer = 0;
      parked = false;
    }
    function check() {
      checking = true;
      draw();
    }
    function draw() {
      drop();
      frame = request(function (time) {
        frame = 0;
        window.animation(time);
      });
    }
    window.requestAnimationFrame = function (callback) {
      if (callback !== window.animation) return request(callback);
      drop();
      var more = needed();
      if (more && checking && DEBUG_STATE) {
        // Something runs on a clock and `Timed` (frame_need.rs) lacks it.
        console.warn("vn-preview: a still picture changed by itself, nothing said it would");
      }
      checking = false;
      if (more) draw();
      else {
        parked = true;
        if (!resting) timer = setTimeout(check, CHECK_MS);
      }
      // The loop cancels the number it got before it asks again: none to cancel,
      // `drop` has done it.
      return 0;
    };
    function wake() {
      awakeUntil = performance.now() + WAKE_MS;
      checking = false;
      if (parked) draw();
    }
    window.addEventListener("message", function (event) {
      if (event.source !== window.parent || !event.data || event.data.type !== "vn-preview-rest") return;
      resting = event.data.rest === true;
    });
    ["message", "resize", "focus", "blur", "pageshow", "pointermove", "pointerdown", "pointerup", "mousemove",
      "mousedown", "mouseup", "wheel", "keydown", "keyup", "touchstart", "touchmove", "touchend", "touchcancel",
    ].forEach(function (type) {
      window.addEventListener(type, wake, { capture: true, passive: true });
    });
    document.addEventListener("mouseleave", wake);
    document.addEventListener("visibilitychange", wake);
  }
  if (IS_PREVIEW) holdStillFrames();
  if (IS_PREVIEW) window.addEventListener("message", function (event) {
    var data = event.data || {};
    if (data.type === "vn-preview-visual") {
      if (!visualParentAllowed(event)) return;
      var op = data.op === "element_at" || data.op === "elements" || data.op === "layout" || data.op === "text" || data.op === "choice_text" ? data.op : "";
      if (!op || typeof data.seq !== "number" || !isFinite(data.seq)) return;
      var req = { seq: data.seq, op: op };
      if (typeof data.hide_text === "boolean") req.hide_text = data.hide_text;
      if (op === "choice_text") {
        if (typeof data.choice !== "number" || !isFinite(data.choice) || data.choice < 0 || data.choice > 64) return;
        req.choice = Math.floor(data.choice);
        if (typeof data.hide === "boolean") req.hide = data.hide;
      }
      if (op === "element_at") {
        if (typeof data.x !== "number" || typeof data.y !== "number" || !isFinite(data.x) || !isFinite(data.y)) return;
        req.x = data.x;
        req.y = data.y;
      }
      pendingVisual.push(JSON.stringify(req));
      if (pendingVisual.length > 8) pendingVisual.shift();
      return;
    }
    if (Object.prototype.hasOwnProperty.call(STAGE_REQUESTS, data.type)) {
      if (visualParentAllowed(event)) queueStageRequest(data);
      return;
    }
    if (data.type === "preview_capabilities_request") {
      postCapabilities();
      return;
    }
    if (data.type === "swap_project") {
      var projectText = typeof data.project_json === "string" ? data.project_json : "";
      var themeText = typeof data.theme_json === "string" ? data.theme_json : "null";
      // Without them the player takes the screens for changed and asks for a reload.
      var screensText = typeof data.screens_json === "string" ? data.screens_json : "null";
      // The asset authors page (asset_credits.json text), appended to the credits.
      var assetCreditsText = typeof data.asset_credits_json === "string" ? data.asset_credits_json : "null";
      var size = new TextEncoder().encode(projectText + themeText + screensText + assetCreditsText).length;
      if (size > SWAP_LIMIT) {
        notifyError("Preview swap rejected: payload is larger than 8 MB; reloading.");
        return;
      }
      pendingSwaps.push(JSON.stringify({
        project_json: projectText,
        theme_json: themeText,
        screens_json: screensText,
        asset_credits_json: assetCreditsText,
      }));
      if (pendingSwaps.length > 4) pendingSwaps.shift();
      return;
    }
    if (data.type !== "show_state" || typeof data.scene !== "string") return;
    var params = new URLSearchParams();
    params.set("scene", data.scene);
    if (typeof data.step === "string" && data.step) params.set("step", data.step);
    // The choice the scene ends with: one past its last step.
    if (data.exit === true) params.set("exit", "1");
    params.set("still", "1");
    params.set("audio", "0");
    // «Как видит игрок» (still_play_version 1): the still's hotspots take the
    // player's mouse and keys; a click only marks a zone visited.
    if (data.play === true) {
      params.set("play", "1");
      // Keys reach the game only through the focused canvas (macroquad's
      // `canvas.onkeydown`). The editor focuses this frame when the mode turns
      // on; we pass that focus on to the canvas. A frame without focus never
      // takes it: the mode stays on while the artist types in the editor's
      // fields, and every edit sends a new still (#hmr64dus review).
      try {
        var canvas = document.getElementById("glcanvas");
        if (canvas && document.hasFocus() && document.activeElement !== canvas) canvas.focus();
      } catch (e) {}
    }
    // The editor's editing frame: a choice shows every answer in its place, the
    // ones their condition hides dimmed. Never sent for play.
    if (data.all_answers === true) params.set("all_answers", "1");
    var query = "?" + params.toString();
    // The scenes leading in, oldest first (still_lead_in_version 2: `scene`,
    // `scene:step` or `scene:step:view`): each
    // encoded on its own, so the commas between them stay commas.
    if (Array.isArray(data.lead_in) && data.lead_in.length) {
      query += "&lead_in=" + data.lead_in.filter(function (id) { return typeof id === "string"; }).map(encodeURIComponent).join(",");
    }
    pendingStill.push(query);
    if (pendingStill.length > 8) pendingStill.shift();
  });

  window.vnPreviewNotifyStuck = notifyStuck;
  window.vnPreviewNotifyEnd = notifyEnd;
  window.vnPreviewNotifyError = notifyError;
  window.vnPreviewNotifyAudioWarning = notifyAudioWarning;
  window.vnPreviewNotifyReady = notifyReady;

  miniquad_add_plugin({
    register_plugin: function (importObject) {
      // UTF-8 byte length of location.search, or 0.
      importObject.env.vn_preview_query_len = function () {
        return new TextEncoder().encode(window.location.search).length;
      };
      importObject.env.vn_preview_query = function (outPtr, outCap) {
        const bytes = new TextEncoder().encode(window.location.search);
        if (bytes.length > outCap) return -1;
        new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
        return bytes.length;
      };
      importObject.env.vn_preview_stuck = function (scenePtr, sceneLen) {
        notifyStuck(UTF8ToString(scenePtr, sceneLen));
      };
      importObject.env.vn_preview_end = function () {
        notifyEnd();
      };
      importObject.env.vn_preview_error = function (messagePtr, messageLen) {
        notifyError(UTF8ToString(messagePtr, messageLen));
      };
      importObject.env.vn_preview_audio_failed_count = function () {
        return window.__VN_AUDIO_FAILURE_COUNT || 0;
      };
      importObject.env.vn_preview_audio = function (messagePtr, messageLen) {
        notifyAudioWarning(UTF8ToString(messagePtr, messageLen), "missing_asset.runtime_audio_missing", "");
      };
      importObject.env.vn_preview_warning = function (codePtr, codeLen, pathPtr, pathLen, messagePtr, messageLen) {
        notifyAudioWarning(
          UTF8ToString(messagePtr, messageLen),
          UTF8ToString(codePtr, codeLen),
          UTF8ToString(pathPtr, pathLen)
        );
      };
      importObject.env.vn_preview_ready = function (screenPtr, screenLen) {
        notifyReady(UTF8ToString(screenPtr, screenLen));
      };
      importObject.env.vn_preview_request_len = function () {
        if (!pendingStill.length) return 0;
        return new TextEncoder().encode(pendingStill[0]).length;
      };
      importObject.env.vn_preview_request_read = function (outPtr, outCap) {
        if (!pendingStill.length) return -1;
        const bytes = new TextEncoder().encode(pendingStill[0]);
        if (bytes.length > outCap) return -1;
        new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
        pendingStill.shift();
        return bytes.length;
      };
      importObject.env.vn_preview_swap_len = function () {
        if (!pendingSwaps.length) return 0;
        return new TextEncoder().encode(pendingSwaps[0]).length;
      };
      importObject.env.vn_preview_swap_read = function (outPtr, outCap) {
        if (!pendingSwaps.length) return -1;
        const bytes = new TextEncoder().encode(pendingSwaps[0]);
        if (bytes.length > outCap) return -1;
        new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
        pendingSwaps.shift();
        return bytes.length;
      };
      importObject.env.vn_preview_debug_state = function (statePtr, stateLen) {
        emitDebugState(statePtr, stateLen);
      };
      // «Как видит игрок»: a zone click (still_play_version 2, #zaukrwkt).
      importObject.env.vn_preview_hotspot_visit = function (payloadPtr, payloadLen) {
        try {
          var visit = JSON.parse(UTF8ToString(payloadPtr, payloadLen));
          postToEditor(Object.assign({}, visit, { type: "vn-preview-hotspot-visit" }));
        } catch (e) {}
      };
      importObject.env.vn_preview_visual_len = function () {
        if (!pendingVisual.length) return 0;
        return new TextEncoder().encode(pendingVisual[0]).length;
      };
      importObject.env.vn_preview_visual_read = function (outPtr, outCap) {
        if (!pendingVisual.length) return -1;
        var bytes = new TextEncoder().encode(pendingVisual[0]);
        if (bytes.length > outCap) return -1;
        new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
        pendingVisual.shift();
        return bytes.length;
      };
      importObject.env.vn_preview_stage_len = function (queue) {
        var pending = pendingStage[queue];
        if (!pending || !pending.length) return 0;
        return new TextEncoder().encode(pending[0]).length;
      };
      importObject.env.vn_preview_stage_read = function (queue, outPtr, outCap) {
        var pending = pendingStage[queue];
        if (!pending || !pending.length) return -1;
        var bytes = new TextEncoder().encode(pending[0]);
        if (bytes.length > outCap) return -1;
        new Uint8Array(wasm_memory.buffer, outPtr, bytes.length).set(bytes);
        pending.shift();
        return bytes.length;
      };
      importObject.env.vn_preview_stage_bytes = function (payloadPtr, payloadLen, bytesPtr, bytesLen) {
        try {
          var payload = JSON.parse(UTF8ToString(payloadPtr, payloadLen));
          payload.bytes = new Uint8Array(wasm_memory.buffer, bytesPtr, bytesLen).slice().buffer;
          postToEditor(payload, [payload.bytes]);
        } catch (e) {}
      };
      importObject.env.vn_preview_visual_result = function (payloadPtr, payloadLen) {
        try {
          postToEditor(JSON.parse(UTF8ToString(payloadPtr, payloadLen)));
        } catch (e) {}
      };
    },
    name: "vn_preview",
    version: 1,
  });

  postCapabilities();

  // In the editor preview, a missing WebGL context would otherwise leave the
  // window black. Only check when a start scene was requested (exported games
  // are unaffected) and report a readable error instead.
  if (/[?&]scene=/.test(window.location.search)) {
    try {
      var probe = document.createElement("canvas");
      var gl = probe.getContext("webgl2") || probe.getContext("webgl");
      if (!gl) {
        notifyError(
          "This preview needs WebGL, but WebKit could not create a WebGL context. " +
            "Try updating the graphics driver or run the editor with GDK_BACKEND=x11.",
        );
      }
    } catch (e) {
      notifyError("This preview needs WebGL, but the WebGL check failed: " + e);
    }
  }
})();
