import { useEffect, useSyncExternalStore } from "react";

/** In a window up to 900 px wide the parts under the top bar lie in one column
 * and scroll as one page (the last rules of styles.css). The page is the
 * shell's `.body`; the row of sections stays at its top. In a wider window
 * nothing here moves and every helper answers "as if there were no page". */

export interface Span {
  top: number;
  bottom: number;
}

function pageElement(): HTMLElement | null {
  return typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".v2-shell > .body");
}

/** The window is narrow: one page scrolls instead of its parts. */
export function pageScrolls(): boolean {
  return typeof window !== "undefined" && typeof window.matchMedia === "function"
    && window.matchMedia("(max-width: 900px)").matches;
}

function onWidth(changed: () => void): () => void {
  const narrow = typeof window.matchMedia === "function" ? window.matchMedia("(max-width: 900px)") : null;
  narrow?.addEventListener("change", changed);
  return () => narrow?.removeEventListener("change", changed);
}

/** `pageScrolls`, following the window's width. */
export function usePageScrolls(): boolean {
  return useSyncExternalStore(onWidth, pageScrolls, () => false);
}

/** What of the page is on screen, between the row of sections and the status line. */
export function pageSpan(): Span | null {
  const page = pageScrolls() ? pageElement() : null;
  if (!page) return null;
  const rail = page.querySelector(".rail");
  return { top: (rail ?? page).getBoundingClientRect()[rail ? "bottom" : "top"], bottom: page.getBoundingClientRect().bottom };
}

/** Whether this height in the window shows the page, not a bar over it. */
export function onPage(clientY: number, span: Span | null = pageSpan()): boolean {
  return !span || (clientY >= span.top && clientY <= span.bottom);
}

/** A pointer's height on the page, which stays when the page moves under it:
 * what a drag compares with where it began. */
export function pageY(event: { clientY: number }): number {
  return event.clientY + pageTop();
}

/** How far the page is scrolled. */
export function pageTop(): number {
  return pageElement()?.scrollTop ?? 0;
}

export function pageTo(top: number): void {
  const page = pageElement();
  if (page) page.scrollTop = top;
}

/** Call `moved` whenever the page scrolls. Returns how to stop listening. */
export function onPageScroll(moved: () => void): () => void {
  const page = pageElement();
  page?.addEventListener("scroll", moved, { passive: true });
  return () => page?.removeEventListener("scroll", moved);
}

/** Scroll no further than needed for `element` to come out from under the bars. */
export function revealOnPage(element: Element): void {
  const span = pageSpan();
  const page = pageElement();
  if (!span || !page) return;
  page.scrollTop += revealShift(element.getBoundingClientRect(), span);
}

/** Something on the stage takes the focus: unless it is seen already, the
 * whole stage comes into view, or that part of it when the stage is higher. */
export function revealOnStage(element: Element): void {
  const span = pageSpan();
  if (!span || revealShift(element.getBoundingClientRect(), span) === 0) return;
  const stage = element.closest(".v2-stage");
  if (stage) revealOnPage(stage);
  revealOnPage(element);
}

/** How far to scroll to show `box`; its top when it is higher than the page. */
export function revealShift(box: Span, span: Span): number {
  if (box.top < span.top) return box.top - span.top;
  if (box.bottom > span.bottom) return Math.min(box.bottom - span.bottom, box.top - span.top);
  return 0;
}

/** Close what was opened at a point of the window (a menu at `opener`) once the
 * page carries the opener away. Returns how to stop listening. Focus that was
 * in the menu is the caller's to give back, without scrolling. */
export function closeWhenPageMoves(opener: HTMLElement | null, close: () => void): () => void {
  if (!opener) return () => {};
  const from = opener.getBoundingClientRect().top;
  return onPageScroll(() => {
    if (Math.abs(opener.getBoundingClientRect().top - from) >= 2) close();
  });
}

/** How near an edge of the page something carried makes it scroll, in px. */
const EDGE = 48;
/** The fastest it scrolls, at the edge itself and past it, in px a second. */
const EDGE_SPEED = 900;

/** Which edges scroll the page: not the one the drag began at, until it has
 * been away from it. A tile taken near the bottom goes up, not down. */
export interface EdgesArmed {
  top: boolean;
  bottom: boolean;
}

export function armEdges(before: EdgesArmed, y: number, span: Span): EdgesArmed {
  return {
    top: before.top || y >= span.top + EDGE || y < span.top,
    bottom: before.bottom || y <= span.bottom - EDGE || y > span.bottom,
  };
}

/** How fast something carried at height `y` scrolls the page, in px a second. */
export function edgeSpeed(y: number, span: Span, armed: EdgesArmed): number {
  const speed = (into: number) => Math.round(EDGE_SPEED * Math.min(1, into / EDGE));
  if (armed.top && y < span.top + EDGE) return -speed(span.top + EDGE - y);
  if (armed.bottom && y > span.bottom - EDGE) return speed(y - (span.bottom - EDGE));
  return 0;
}

/** Scroll the page while something is carried at its top or bottom edge, for as
 * long as it is held there. `at` tells its height in the window, or null when
 * nothing is carried. Returns how to stop. */
export function scrollAtEdges(at: () => number | null): () => void {
  let armed: EdgesArmed = { top: false, bottom: false };
  let last = performance.now();
  let rest = 0;
  let frame = requestAnimationFrame(function step(now) {
    frame = requestAnimationFrame(step);
    const y = at();
    const span = pageSpan();
    const page = pageElement();
    const passed = Math.min(50, now - last) / 1000;
    last = now;
    if (y === null || !span || !page) return;
    armed = armEdges(armed, y, span);
    const speed = edgeSpeed(y, span, armed);
    // Whole pixels: the page drops the parts of one, and they add up.
    rest = speed === 0 ? 0 : rest + speed * passed;
    const by = Math.trunc(rest);
    rest -= by;
    if (by !== 0) page.scrollTop += by;
  });
  return () => cancelAnimationFrame(frame);
}

/** While something is dragged and the page scrolls, the pointer rests but what
 * is under it changes: tell the drag, as if the pointer had moved. */
export function usePageMovesDrags(): void {
  useEffect(() => {
    let held: PointerEvent | null = null;
    const down = (event: PointerEvent) => { held = event; };
    const move = (event: PointerEvent) => { if (held?.pointerId === event.pointerId) held = event.buttons ? event : null; };
    const up = () => { held = null; };
    const scroll = (event: Event) => {
      if (!held || event.target !== pageElement() || !(held.target instanceof Element)) return;
      const { pointerId, pointerType, isPrimary, clientX, clientY, button, buttons, shiftKey, altKey, ctrlKey, metaKey } = held;
      held.target.dispatchEvent(new PointerEvent("pointermove", {
        bubbles: true, cancelable: true, pointerId, pointerType, isPrimary, clientX, clientY, button, buttons, shiftKey, altKey, ctrlKey, metaKey,
      }));
    };
    window.addEventListener("pointerdown", down, true);
    window.addEventListener("pointermove", move, true);
    window.addEventListener("pointerup", up, true);
    window.addEventListener("pointercancel", up, true);
    window.addEventListener("scroll", scroll, true);
    return () => {
      window.removeEventListener("pointerdown", down, true);
      window.removeEventListener("pointermove", move, true);
      window.removeEventListener("pointerup", up, true);
      window.removeEventListener("pointercancel", up, true);
      window.removeEventListener("scroll", scroll, true);
    };
  }, []);
}
