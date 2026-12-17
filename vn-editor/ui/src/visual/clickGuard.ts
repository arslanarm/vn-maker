/**
 * Swallow the click that ends a pointer gesture so it cannot reach the visual
 * overlay. After a normal pointerup the click follows in the same task, so a
 * 0 ms cleanup is enough. After an Escape-cancel the pointer is still down:
 * keep the guard until pointerup (then the next task), pointercancel or blur.
 */
export function swallowNextClick({ waitForPointerUp = false }: { waitForPointerUp?: boolean } = {}): void {
  let timer: number | undefined;
  const cleanup = () => {
    window.removeEventListener("click", swallow, true);
    window.removeEventListener("pointerup", onPointerUp, true);
    window.removeEventListener("pointercancel", onPointerCancel, true);
    window.removeEventListener("blur", onBlur);
    if (timer !== undefined) window.clearTimeout(timer);
  };
  const swallow = (event: MouseEvent) => {
    event.preventDefault();
    event.stopPropagation();
    event.stopImmediatePropagation();
    cleanup();
  };
  const onPointerUp = () => {
    window.removeEventListener("pointerup", onPointerUp, true);
    if (timer !== undefined) window.clearTimeout(timer);
    timer = window.setTimeout(cleanup, 0);
  };
  const onPointerCancel = () => cleanup();
  const onBlur = () => cleanup();
  window.addEventListener("click", swallow, true);
  window.addEventListener("blur", onBlur);
  if (waitForPointerUp) {
    window.addEventListener("pointerup", onPointerUp, true);
    window.addEventListener("pointercancel", onPointerCancel, true);
  } else {
    timer = window.setTimeout(cleanup, 0);
  }
}
