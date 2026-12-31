import { useEditor } from "./store";

/** Closing the window and leaving it, for as long as the page is there. Not in
 * a component: when React gives up on the editor, the edits still have to be
 * asked about (#j8aj5np9). */
export function watchWindow() {
  const { api, closeWindow } = useEditor.getState();
  api.onWindowClose?.(closeWindow);
  const flush = () => void useEditor.getState().flushRecovery();
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden") flush();
  });
  if ("__TAURI_INTERNALS__" in window) window.addEventListener("blur", flush);
}
