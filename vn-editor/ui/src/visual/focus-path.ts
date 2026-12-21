import { useCallback, useEffect, useRef } from "react";

export type FocusPathKind = "theme" | "screens";
export type FocusPathDetail = { kind: FocusPathKind; path: string } | null;

/** Lights (or clears, with `null`) the reverse highlight of the visual editor. */
export function dispatchFocusPath(detail: FocusPathDetail): void {
  window.dispatchEvent(new CustomEvent("vn-visual-focus-path", { detail }));
}

/**
 * A `focus(path, kind)` sender for inspector fields. The reverse highlight
 * lives only while the field that lit it is mounted (#n4hp57nh): if this
 * sender lit a path, it sends `null` when the component unmounts or when
 * `owner` (the selected element the fields belong to) changes.
 */
export function useFocusPathSender(owner: unknown): (path: string | null, kind: FocusPathKind) => void {
  const lit = useRef(false);
  useEffect(
    () => () => {
      if (!lit.current) return;
      lit.current = false;
      dispatchFocusPath(null);
    },
    [owner],
  );
  return useCallback((path: string | null, kind: FocusPathKind) => {
    lit.current = Boolean(path);
    dispatchFocusPath(path ? { kind, path } : null);
  }, []);
}
