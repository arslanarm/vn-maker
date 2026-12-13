import { useEffect, useRef } from "react";
import { useEditor } from "../store";

/// The browser mock has no wasm player window; the iframe stands in for the
/// `vnprev://` player and reports through the same postMessage bridge.
export function MockPreview() {
  const preview = useEditor((state) => state.preview);
  const ended = useEditor((state) => state.previewEnded);
  const previewError = useEditor((state) => state.previewError);
  const sceneId = useEditor((state) => state.sceneId);
  const snapshot = useEditor((state) => state.snapshot);
  const previewStuck = useEditor((state) => state.previewStuck);
  const previewFailed = useEditor((state) => state.previewFailed);
  const previewWarning = useEditor((state) => state.previewWarning);
  const markPreviewEnded = useEditor((state) => state.markPreviewEnded);
  const closePreview = useEditor((state) => state.closePreview);
  const openProblems = useEditor((state) => state.setTab);
  const frame = useRef<HTMLIFrameElement>(null);

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.source !== frame.current?.contentWindow) return;
      const data = event.data ?? {};
      if (data.type === "vn-preview-stuck" && typeof data.scene === "string") {
        previewStuck(data.scene);
      } else if (data.type === "vn-preview-ended") {
        markPreviewEnded();
      } else if (data.type === "vn-preview-error" && typeof data.message === "string") {
        previewFailed(data.message);
      } else if (
        data.type === "vn-preview-audio-warning" &&
        typeof data.message === "string"
      ) {
        previewWarning(data.message);
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [markPreviewEnded, previewFailed, previewStuck, previewWarning]);

  if (!preview) return null;
  const scene = sceneId ?? snapshot?.project.meta.start_scene ?? "";
  const title = snapshot?.project.scenes[scene]?.title ?? scene;
  return (
    <div className="preview-overlay" role="dialog" aria-label="Mock preview">
      <div className="preview-window">
        <header className="row spread">
          <strong>Preview — {title}</strong>
          <span className="badge">mock</span>
        </header>
        {previewError ? (
          <p className="error" role="alert">
            Preview failed: {previewError}
          </p>
        ) : ended ? (
          <h3>The End</h3>
        ) : null}
        <iframe
          ref={frame}
          className="preview-player"
          title="Mock player"
          src={preview.url}
        />
        <div className="row">
          <button
            onClick={() => {
              openProblems("problems");
            }}
          >
            Open Problems
          </button>
          <button className="primary" onClick={() => closePreview()}>
            Close preview
          </button>
        </div>
      </div>
    </div>
  );
}
