/** A card that moved, or was duplicated or deleted, takes the focus on the next
 * frame, once the strip has drawn the change. By then the artist (or a test)
 * may have focused something else: that newer focus wins (#vt8v45a8). */

/** Whether the late focus may still be applied: the focus is where it was
 * when the key was pressed, or it was lost with a redrawn element. */
export function mayRefocus(active: Element | null, from: Element | null, body: Element | null): boolean {
  return active === null || active === body || active === from;
}

/** `from` is where the focus was when the action began: read it before the
 * action, whose own redraw may already move the focus. */
export function focusLater(selector: string, from: Element | null = document.activeElement) {
  requestAnimationFrame(() => {
    if (!mayRefocus(document.activeElement, from, document.body)) return;
    document.querySelector<HTMLElement>(selector)?.focus();
  });
}
