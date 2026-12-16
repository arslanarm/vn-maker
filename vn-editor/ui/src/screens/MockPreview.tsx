import { useEffect, useRef } from "react";
import { t } from "../i18n";
import { PreviewErrorNotice } from "../components/PreviewErrorNotice";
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
        previewFailed(
          data.code
            ? { code: data.code, message: data.message, target: data.target, raw: data.message }
            : data.message,
        );
      } else if (
        data.type === "vn-preview-audio-warning" &&
        typeof data.message === "string"
      ) {
        previewWarning({
          message: data.message,
          code: typeof data.code === "string" ? data.code : undefined,
          assetPath: typeof data.assetPath === "string" ? data.assetPath : undefined,
        });
      }
    }
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [markPreviewEnded, previewFailed, previewStuck, previewWarning]);

  if (!preview) return null;
  const scene = sceneId ?? snapshot?.project.meta.start_scene ?? "";
  const title = snapshot?.project.scenes[scene]?.title ?? scene;
  return (
    <div className="preview-overlay" role="dialog" aria-label={t("mock.aria")}>
      <div className="preview-window">
        <header className="row spread">
          <strong>{t("mock.preview", { title })}</strong>
          <span className="badge">{t("app.mock")}</span>
        </header>
        {previewError ? (
          <PreviewErrorNotice
            error={previewError}
            prefixKey="mock.failed"
            testId="mock-preview-error"
          />
        ) : ended ? (
          <h3>{t("mock.end")}</h3>
        ) : null}
        <iframe
          ref={frame}
          className="preview-player"
          title={t("mock.playerTitle")}
          src={preview.url}
        />
        <div className="row">
          <button
            onClick={() => {
              openProblems("problems");
            }}
          >
            {t("mock.openProblems")}
          </button>
          <button className="primary" onClick={() => closePreview()}>
            {t("mock.close")}
          </button>
        </div>
      </div>
    </div>
  );
}
