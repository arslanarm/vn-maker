import { api } from "./api";
import { createEditorStore } from "./state/editor";

export const useEditor = createEditorStore(api);

// Exposed for Playwright/QA to seed issue scenarios (runtime issues arrive with
// the preview task). Harmless in production; the store is in-memory.
if (typeof window !== "undefined") {
  (
    window as unknown as { __VN_EDITOR_STORE__?: typeof useEditor }
  ).__VN_EDITOR_STORE__ = useEditor;
}
