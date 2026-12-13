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
    let unlisten: (() => void) | undefined;
    void import("@tauri-apps/api/event").then(async ({ listen }) => {
      unlisten = await listen<{ scene: string; at: number }>("preview://stuck", (event) => {
        useEditor.getState().previewStuck(event.payload.scene);
      });
    });
    return () => unlisten?.();
  }, []);

  return (
    <>
      {snapshot ? <Shell /> : <Welcome />}
      {preview?.mock && <MockPreview />}
    </>
  );
}
