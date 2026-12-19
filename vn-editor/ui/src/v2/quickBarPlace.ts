// "Stands at" of the quick bar (QA M3). Dragging the bar gives it a free place
// (`quick_bar.positioning`), which wins over `quick_bar.position`. The control
// shows that as a third choice, "Where you dragged it", so it never says "In
// the dialogue box" while the bar stands elsewhere. Picking one of the two
// stored places drops the free place.

import type { Text } from "../theme/settingsCatalog";

export const QUICK_BAR_POSITION = "quick_bar.position";
export const DRAGGED = "dragged";
export const DRAGGED_LABEL: Text = { en: "Where you dragged it", ru: "Где перетащили" };

type Doc = Record<string, unknown>;

function quickBar(doc: Doc): Record<string, unknown> | null {
  const quick = doc.quick_bar;
  return quick && typeof quick === "object" ? (quick as Record<string, unknown>) : null;
}

export function isDragged(doc: Doc): boolean {
  const positioning = quickBar(doc)?.positioning;
  return positioning !== undefined && positioning !== null;
}

/** The value the control shows. */
export function quickBarPlaceShown(doc: Doc, stored: unknown): unknown {
  return isDragged(doc) ? DRAGGED : stored;
}

/** The control's options: the stored places, plus the free place while there is one. */
export function quickBarPlaceOptions(doc: Doc, options: Record<string, Text>): Record<string, Text> {
  return isDragged(doc) ? { ...options, [DRAGGED]: DRAGGED_LABEL } : options;
}

/** A picked stored place takes the bar back from where it was dragged. */
export const FREE_PLACE_PATH = "quick_bar.positioning";
