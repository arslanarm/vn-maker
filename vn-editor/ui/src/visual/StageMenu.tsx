import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import { swallowNextClick } from "./clickGuard";
import { stageMenuPlace } from "./stageMenuPlace";
import { pageSpan, revealOnPage } from "./pageScroll";

/** A list opened by a button on the stage; put it next to that button, in the
 * same positioned element. It stays inside the stage, over everything on it
 * (the `aria-expanded` rule in styles.css), and closes by Esc or a press
 * elsewhere. Such a press on the stage does nothing but close it. */
export function StageMenu({ role, label, testId, end = false, onClose, children }: {
  role: "menu" | "listbox";
  label: string;
  testId: string;
  /** Lined up with the button's right edge. */
  end?: boolean;
  onClose: () => void;
  children: ReactNode;
}) {
  const list = useRef<HTMLUListElement>(null);
  const seenAtOpen = useRef<{ part?: { top: number; bottom: number } } | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useLayoutEffect(() => {
    const node = list.current;
    const owner = node?.parentElement;
    const stage = node?.closest(".stage-overlay");
    if (!node || !owner || !stage) return;
    // As it was opened: scrolling the page later carries the menu along.
    const span = pageSpan();
    const top = stage.getBoundingClientRect().top;
    const seen = (seenAtOpen.current ??= { part: span ? { top: span.top - top, bottom: span.bottom - top } : undefined }).part;
    const place = () => {
      const around = stage.getBoundingClientRect();
      const box = owner.getBoundingClientRect();
      const button = { left: box.left - around.left, top: box.top - around.top, width: box.width, height: box.height };
      const height = node.scrollHeight + node.offsetHeight - node.clientHeight;
      const spot = stageMenuPlace({ stage: around, button, menu: { width: node.offsetWidth, height }, end, seen });
      node.style.left = `${spot.left - button.left}px`;
      node.style.top = `${spot.top - button.top}px`;
      node.style.maxHeight = `${spot.maxHeight}px`;
    };
    place();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    return () => observer.disconnect();
  });

  useEffect(() => {
    const owner = list.current?.parentElement;
    // Too little of the stage may be seen in a narrow window to hold it.
    if (list.current) revealOnPage(list.current);
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      // Only the menu closes: the selection and the typing under it stay.
      event.preventDefault();
      event.stopImmediatePropagation();
      if (list.current?.contains(document.activeElement)) owner?.querySelector<HTMLElement>("[aria-expanded]")?.focus({ preventScroll: true });
      close.current();
    };
    const onPress = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target || owner?.contains(target)) return;
      close.current();
      // Another menu's button opens that menu at once.
      if (event.button !== 0 || !target.closest(".stage-overlay") || target.closest("[aria-haspopup]")) return;
      event.stopImmediatePropagation();
      swallowNextClick({ waitForPointerUp: true });
      // It would also move the focus and end the typing. The menu is gone by
      // the time this comes, so it is not one of the listeners below. A press
      // by touch sends none until it ends: the next one must not be eaten.
      const onMouseDown = (down: MouseEvent) => {
        down.preventDefault();
        down.stopImmediatePropagation();
        done();
      };
      const done = () => {
        window.removeEventListener("mousedown", onMouseDown, true);
        window.removeEventListener("pointerup", done, true);
        window.removeEventListener("pointercancel", done, true);
      };
      window.addEventListener("mousedown", onMouseDown, true);
      window.addEventListener("pointerup", done, true);
      window.addEventListener("pointercancel", done, true);
    };
    window.addEventListener("keydown", onKey, true);
    window.addEventListener("pointerdown", onPress, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      window.removeEventListener("pointerdown", onPress, true);
    };
  }, []);

  return (
    <ul ref={list} className="stage-menu" role={role} aria-label={label} data-testid={testId}>
      {children}
    </ul>
  );
}
