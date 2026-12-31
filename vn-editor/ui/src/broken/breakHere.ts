import { useEffect, useReducer } from "react";

declare const __VN_E2E__: boolean;

/** Playwright's switch: the places named in `window.__VN_BREAK__` fail as they
 * are drawn, at once after a "vn-break" event. Only its own build has it;
 * `scripts/check-e2e-switch.sh` makes sure the usual one does not. */
export function BreakHere({ place }: { place: string }): null {
  if (__VN_E2E__) {
    // The constant never changes within a build, so the order of hooks doesn't either.
    /* eslint-disable react-hooks/rules-of-hooks */
    const [, redraw] = useReducer((count: number) => count + 1, 0);
    useEffect(() => {
      window.addEventListener("vn-break", redraw);
      return () => window.removeEventListener("vn-break", redraw);
    }, []);
    /* eslint-enable react-hooks/rules-of-hooks */
    const broken = (window as unknown as { __VN_BREAK__?: string[] }).__VN_BREAK__;
    if (broken?.includes(place)) throw new Error(`broken on purpose: ${place}`);
  }
  return null;
}
