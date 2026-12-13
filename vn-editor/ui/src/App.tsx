import { useEffect } from "react";
import { useEditor } from "./store";
import { Shell } from "./screens/Shell";
import { MockPreview } from "./screens/MockPreview";
import { Welcome } from "./screens/Welcome";

export function App() {
  const snapshot = useEditor((state) => state.snapshot);
  const preview = useEditor((state) => state.preview);
  const loadRecent = useEditor((state) => state.loadRecent);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  useEffect(() => {
    if (!("__TAURI_INTERNALS__" in window)) return;
    let unlistenStuck: (() => void) | undefined;
    let unlistenError: (() => void) | undefined;
    let unlistenWarning: (() => void) | undefined;
    let disposed = false;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      const stuck = await listen<{ scene: string }>(
        "preview://stuck",
        (event) => {
          useEditor.getState().previewStuck(event.payload.scene);
        },
      );
      if (disposed) {
        stuck();
        return;
      }
      unlistenStuck = stuck;
      const error = await listen<{ message: string }>(
        "preview://error",
        (event) => {
          useEditor.getState().previewFailed(event.payload.message);
        },
      );
      if (disposed) {
        error();
        stuck();
        return;
      }
      unlistenError = error;
      const warning = await listen<{ message: string }>(
        "preview://warning",
        (event) => {
          useEditor.getState().previewWarning(event.payload.message);
        },
      );
      if (disposed) {
        warning();
        error();
        stuck();
        return;
      }
      unlistenWarning = warning;
    });
    return () => {
      disposed = true;
      unlistenStuck?.();
      unlistenError?.();
      unlistenWarning?.();
    };
  }, []);

  return (
    <>
      {snapshot ? <Shell /> : <Welcome />}
      {preview?.mock && <MockPreview />}
    </>
  );
}
