export interface VisualField {
  path: string;
}

export interface VisualElementInfo {
  id: string;
  screen: string;
  kind: string;
  theme_paths: string[];
  screens_paths: string[];
  popover: string[];
  move_fields: VisualField[];
  resize_fields: VisualField[];
  geometry: string;
}

export interface VisualRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface VisualLayout {
  viewport: { w: number; h: number };
  area: VisualRect;
  scaling: "native" | "stretch" | "fit";
  scale_x: number;
  scale_y: number;
  font_scale: number;
  base_width: number;
  base_height: number;
}

export interface VisualElementHit {
  id: string;
  kind?: string;
  screen?: string;
  state?: string;
  rect: VisualRect;
  visible_rect?: VisualRect;
  /** Click/hover target when larger than `rect` (a thin line). `rect` is what the selection frame outlines. */
  hit_rect?: VisualRect;
  /** The box the element's placement (anchor + offset) positions, when the frame
   * differs from it (a text: frame = glyphs, place = layout box). Drags write the
   * position from it so the element does not jump (#6ht9abd8). */
  place_rect?: VisualRect;
  /** The part of the screen a `position` fraction is counted in, when not all of
   * it: the answers beside the line they answer. */
  room_rect?: VisualRect;
  /** Per-row rectangles of a list element whose rows are edited one by one (`help.rows`). */
  item_rects?: VisualRect[];
  /** Section those rows belong to (the help tab shown). */
  item_section?: number;
  shape?: string;
  points?: Array<{ x: number; y: number }>;
  z?: number;
  interactive?: boolean;
  disabled?: boolean;
  source?: "theme" | "screens" | "scene";
  move?: "theme" | "screens" | "scene" | "none";
  resize?: "theme" | "screens" | "scene" | "none";
  child_of?: string | null;
  /** Scene on screen. */
  scene_id?: string;
  /** Step of that scene which set the element; absent when none did. */
  step_id?: string;
  /** Field of the step, or of the scene when `step_id` is absent. */
  field?: string;
  /** An answer its condition hides from the player at this moment; the player
   * draws it, dimmed, only on the editing frame (`all_answers`). */
  condition_hides?: boolean;
  /** Set by the editor (`answerHits`): the button's place among the drawn
   * ones, which is how the player counts them in `choice_text`. */
  answer_place?: number;
  /** Current values of what a drag changes (x/y/scale, zoom, …). */
  values?: Record<string, unknown>;
}

export interface VisualResultPayload {
  type: "vn-preview-visual-result";
  seq: number;
  op: "elements" | "element_at";
  screen: string;
  state: string;
  revision: number;
  scene?: string | null;
  step_id?: string | null;
  generation?: string | null;
  layout?: VisualLayout;
  elements?: VisualElementHit[];
  element?: VisualElementHit | null;
}

export interface VisualFocusTarget {
  kind: "theme" | "screens";
  path: string;
}
