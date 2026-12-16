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
  shape?: string;
  points?: Array<{ x: number; y: number }>;
  z?: number;
  interactive?: boolean;
  disabled?: boolean;
  source?: "theme" | "screens" | "scene";
  move?: "theme" | "screens" | "none";
  resize?: "theme" | "screens" | "none";
  child_of?: string | null;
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
