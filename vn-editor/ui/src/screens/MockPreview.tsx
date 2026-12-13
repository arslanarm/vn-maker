import { useEditor } from "../store";

/// The browser mock has no wasm player window; this overlay plays the role of
/// the preview window and simulates the vn-preview bridge events.
export function MockPreview() {
  const preview = useEditor((state) => state.preview);
  const ended = useEditor((state) => state.previewEnded);
  const sceneId = useEditor((state) => state.sceneId);
  const snapshot = useEditor((state) => state.snapshot);
  const previewStuck = useEditor((state) => state.previewStuck);
  const markPreviewEnded = useEditor((state) => state.markPreviewEnded);
  const closePreview = useEditor((state) => state.closePreview);
  const openProblems = useEditor((state) => state.setTab);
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
        <div className="preview-stage">
          <p className="muted">Mock preview — edits are not rendered by the player here.</p>
          <p>
            Scene: <code>{scene}</code> · {snapshot?.project.scenes[scene]?.steps.length ?? 0} steps
          </p>
          {ended ? <h3>The End</h3> : <p className="preview-line">Nice view, isn&apos;t it?</p>}
        </div>
        <div className="row">
          <button onClick={() => previewStuck(scene)}>Simulate stuck</button>
          <button onClick={() => markPreviewEnded()}>End preview</button>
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
