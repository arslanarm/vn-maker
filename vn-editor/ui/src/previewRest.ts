import type { EditorApi } from "./api/types";

/** Lets the previews rest while the "Play from here" window is in use: they are
 * under it, and nothing tells their pages so (#tf3x9mm5). A resting preview
 * still draws what the editor sends; what moves by itself waits, and goes on
 * from there. Players from before this ignore the message. */
export function restPreviewsUnderGame(api: Pick<EditorApi, "onGameInUse">, page: Window = window): () => void {
  let resting = false;
  const tell = (player: Window | null) => player?.postMessage({ type: "vn-preview-rest", rest: resting }, "*");
  // A player that has just loaded says what it can do: it knows nothing yet.
  const onMessage = (event: MessageEvent) => {
    if (resting && event.data?.type === "vn-preview-capabilities") tell(event.source as Window | null);
  };
  page.addEventListener("message", onMessage);
  const stop = api.onGameInUse?.((inUse) => {
    if (inUse === resting) return;
    resting = inUse;
    page.document.querySelectorAll("iframe").forEach((frame) => tell(frame.contentWindow));
  });
  return () => {
    page.removeEventListener("message", onMessage);
    stop?.();
  };
}
