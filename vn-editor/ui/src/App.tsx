import { useEffect } from "react";
import { useEditor } from "./store";
import { Shell } from "./screens/Shell";
import { invalidateAllPreviews } from "./assets/preview";
import { MockPreview } from "./screens/MockPreview";
import { Welcome } from "./screens/Welcome";

export function App() {
  const snapshot = useEditor((state) => state.snapshot);
  const preview = useEditor((state) => state.preview);
  const loadRecent = useEditor((state) => state.loadRecent);
  const refreshAssets = useEditor((state) => state.refreshAssets);

  useEffect(() => {
    void loadRecent();
  }, [loadRecent]);

  useEffect(() => {
    const onFocus = () => {
      void useEditor.getState().refreshAssets();
    };
    const onAssetsChanged = () => invalidateAllPreviews();
    window.addEventListener("focus", onFocus);
    window.addEventListener("vn-assets-changed", onAssetsChanged);
    let unlistenFocus: (() => void) | undefined;
    let disposed = false;
    if ("__TAURI_INTERNALS__" in window) {
      void import("@tauri-apps/api/window").then(async ({ getCurrentWindow }) => {
        const unlisten = await getCurrentWindow().onFocusChanged(({ payload }) => {
          if (payload) void useEditor.getState().refreshAssets();
        });
        if (disposed) unlisten();
        else unlistenFocus = unlisten;
      });
    }
    return () => {
      disposed = true;
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("vn-assets-changed", onAssetsChanged);
      unlistenFocus?.();
    };
  }, [refreshAssets]);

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
