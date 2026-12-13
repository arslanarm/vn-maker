import { api } from "./api";
import { createEditorStore } from "./state/editor";

export const useEditor = createEditorStore(api);

// Exposed for Playwright/QA to seed issue scenarios in the browser/mock build
// only; real Tauri builds keep the store private.
const inTauri = typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;
if (typeof window !== "undefined" && !inTauri) {
  (
    window as unknown as { __VN_EDITOR_STORE__?: typeof useEditor }
  ).__VN_EDITOR_STORE__ = useEditor;
}
