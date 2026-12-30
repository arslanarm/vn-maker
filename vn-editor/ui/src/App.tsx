import { useEffect } from "react";
import { useEditor } from "./store";
import { Shell } from "./screens/Shell";
import { invalidateAllPreviews } from "./assets/preview";
import { MockPreview } from "./screens/MockPreview";
import { Welcome } from "./screens/Welcome";
import { AddFontDialog } from "./components/AddFontDialog";
import { ConfirmDialog } from "./components/ConfirmDialog";
import { RecoveryPrompt } from "./components/RecoveryPrompt";
import { TutorialController } from "./components/TutorialUI";
import "./projectReset";
import { ControlsSheet } from "./v2/ControlsSheet";

function AppInner() {
  const snapshot = useEditor((state) => state.snapshot);
  const openings = useEditor((state) => state.openings);
  const preview = useEditor((state) => state.preview);
  const loadRecent = useEditor((state) => state.loadRecent);
  const refreshAssets = useEditor((state) => state.refreshAssets);

  useEffect(() => {
    void useEditor.getState().reopenAfterRestart();
    void loadRecent();
  }, [loadRecent]);

  useEffect(() => {
    const inTauri = "__TAURI_INTERNALS__" in window;
    const onFocus = () => {
      void useEditor.getState().refreshAssets();
    };
    const onAssetsChanged = () => invalidateAllPreviews();
    window.addEventListener("vn-assets-changed", onAssetsChanged);
    if (!inTauri) window.addEventListener("focus", onFocus);
    let unlistenFocus: (() => void) | undefined;
    let disposed = false;
    if (inTauri) {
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
      if (!inTauri) window.removeEventListener("focus", onFocus);
      window.removeEventListener("vn-assets-changed", onAssetsChanged);
      unlistenFocus?.();
    };
  }, [refreshAssets]);

  useEffect(() => {
    const flush = () => {
      void useEditor.getState().flushRecovery();
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    document.addEventListener("visibilitychange", onVisibility);
    const inTauri = "__TAURI_INTERNALS__" in window;
    if (inTauri) window.addEventListener("blur", flush);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      if (inTauri) window.removeEventListener("blur", flush);
    };
  }, []);

  useEffect(() => {
    const { api, closeWindow } = useEditor.getState();
    return api.onWindowClose?.(closeWindow);
  }, []);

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
      const error = await listen<Record<string, unknown>>(
        "preview://error",
        (event) => {
          useEditor.getState().previewFailed(event.payload);
        },
      );
      if (disposed) {
        error();
        stuck();
        return;
      }
      unlistenError = error;
      const warning = await listen<{
        message: string;
        code?: string | null;
        asset_path?: string | null;
      }>(
        "preview://warning",
        (event) => {
          useEditor.getState().previewWarning({
            message: event.payload.message,
            code: event.payload.code ?? undefined,
            assetPath: event.payload.asset_path ?? undefined,
          });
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
      <ConfirmDialog />
      <AddFontDialog />
      <TutorialController />
      {/* Another project gets a new shell: open panels, searches and scroll places go. */}
      {snapshot ? <Shell key={openings} /> : <Welcome key={openings} />}
      <RecoveryPrompt />
      {preview?.mock && <MockPreview />}
    </>
  );
}

export function App() {
  if (typeof window !== "undefined" && new URLSearchParams(window.location.search).has("v2-controls")) {
    return <ControlsSheet />;
  }
  return <AppInner />;
}
