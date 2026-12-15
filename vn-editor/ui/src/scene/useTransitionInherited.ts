import { useEffect, useState } from "react";
import type { Theme } from "../api/types";
import {
  loadTransitionInherited,
  type ResolvedTransition,
  type TransitionContext,
} from "./transitions";

const FALLBACK: ResolvedTransition = {
  kind: "none",
  duration_ms: 0,
  easing: "ease_in_out",
  direction: null,
  color: "#000000",
  phase: "out_in",
  scale_from: 0.92,
  scale_to: 1,
  skippable: true,
  wait: false,
};

/** Resolve inherited transition values through core wasm for the given theme. */
export function useTransitionInherited(
  theme: Theme | null | undefined,
  category: TransitionContext,
): ResolvedTransition {
  const [inherited, setInherited] = useState<ResolvedTransition>(FALLBACK);
  useEffect(() => {
    let alive = true;
    void loadTransitionInherited(theme, category)
      .then((value) => {
        if (alive) setInherited(value);
      })
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [theme, category]);
  return inherited;
}
