/**
 * The stage still's request key: everything the still sent to the player is
 * built from. Equal keys mean the same still, so the preview frame can say it
 * has settled on what the editor shows (`data-still-settled`, #3wk99z9q).
 */
export function stillRequestKey(parts: ReadonlyArray<string | number>): string {
  return parts.map(String).join("\u0001");
}

/** The player has been sent the still for exactly the wanted request. */
export function stillSettled(wanted: string, sent: string): boolean {
  return sent !== "" && sent === wanted;
}

/** Whether a pointer pressed on `target` may start a drag the stage still
 * waits for (dnd-kit rows). A drop-down list never drags, and the native list
 * (WebKitGTK) keeps its pointer release, so waiting on it froze the still on
 * the old scene until the next click (#nxnj7eyy F3). */
export function pointerMayDrag(target: { tagName?: string; closest?: (selector: string) => unknown } | null): boolean {
  if (!target?.tagName) return true;
  const tag = target.tagName.toUpperCase();
  if (tag === "SELECT" || tag === "OPTION") return false;
  // A stage waiting for its frames takes no press, and must get them.
  return !target.closest?.("select") && !target.closest?.(".stage-overlay.paused");
}
