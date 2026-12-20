import { useEffect } from "react";
import { useEditor } from "../store";
import { usualAnchor } from "./geometry";
import type { Rect } from "./geometry";
import type { VisualLayout } from "./types";

/**
 * «Sticks to» shows where the selected element sits when no anchor is saved:
 * the cell a drag would write (#6ht9abd8). View state only, nothing is written.
 * Each stage clears only what it published, so two mounted stages never fight.
 */
export function useSelectedPlace(fields: string[] | null, place: Rect | null, layout: VisualLayout | null) {
  const key = fields?.join("\n") ?? "";
  const anchor = fields && fields.length > 0 && place && layout ? usualAnchor(place, layout) : null;
  useEffect(() => {
    if (!anchor || !key) return;
    const store = useEditor.getState();
    const current = store.visualSelectedPlace;
    let published = current;
    if (current?.anchor !== anchor || current.fields.join("\n") !== key) {
      published = { fields: key.split("\n"), anchor };
      store.setVisualSelectedPlace(published);
    }
    return () => {
      const now = useEditor.getState();
      if (now.visualSelectedPlace === published) now.setVisualSelectedPlace(null);
    };
  }, [anchor, key]);
}
