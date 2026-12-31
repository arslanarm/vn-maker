import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";

export interface PopMenuAt {
  x: number;
  y: number;
  /** Gets the focus back when the menu is left by the keyboard. */
  opener: HTMLElement | null;
}

/** A small menu at a point of the window. Escape, Tab and a press anywhere else
 * close it; what it was opened on closes it when that moves away. Its items are
 * `<button role="menuitem">`. */
export function PopMenu({ at, label, testId, onClose, children }: {
  at: PopMenuAt;
  label: string;
  testId: string;
  onClose: () => void;
  children: ReactNode;
}) {
  const root = useRef<HTMLDivElement>(null);
  const close = useRef(onClose);
  close.current = onClose;
  const [place, setPlace] = useState({ left: at.x, top: at.y });
  useLayoutEffect(() => {
    const box = root.current!.getBoundingClientRect();
    setPlace({
      left: Math.max(8, Math.min(at.x, window.innerWidth - box.width - 8)),
      top: Math.max(8, Math.min(at.y, window.innerHeight - box.height - 8)),
    });
    root.current!.querySelector<HTMLElement>("button:not(:disabled)")?.focus({ preventScroll: true });
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" && event.key !== "Tab") return;
      event.preventDefault();
      event.stopPropagation();
      at.opener?.focus({ preventScroll: true });
      close.current();
    };
    const onPointer = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node | null)) close.current();
    };
    window.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onPointer, true);
    return () => {
      window.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onPointer, true);
    };
  }, [at]);
  useEffect(() => {
    const gone = () => close.current();
    window.addEventListener("resize", gone);
    return () => window.removeEventListener("resize", gone);
  }, []);
  return createPortal(
    <div
      className="v2-add-menu v2-step-menu"
      role="menu"
      aria-label={label}
      data-testid={testId}
      style={place}
      ref={root}
      onKeyDown={(event) => {
        if (!["ArrowDown", "ArrowUp", "Home", "End"].includes(event.key)) return;
        event.preventDefault();
        event.stopPropagation();
        const items = [...root.current!.querySelectorAll<HTMLButtonElement>("button:not(:disabled)")];
        const current = items.indexOf(document.activeElement as HTMLButtonElement);
        const next = event.key === "Home" ? 0 : event.key === "End" ? items.length - 1
          : (current + (event.key === "ArrowDown" ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }}
    >
      {children}
    </div>,
    document.body,
  );
}
