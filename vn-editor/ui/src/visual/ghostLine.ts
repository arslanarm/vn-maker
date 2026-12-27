import { placeByPositioning, type Positioning, type Rect, type VisualLayout } from "./geometry";

/** Where the dialogue box would be, as fractions of the frame, for the ghost
 * box of a moment with no line (QA P2-9). Mirrors the player's
 * `DialogueGeometry::new` (box mode: placed or legacy margins) and
 * `AdvGeometry` (the bottom gradient band). `theme` is the full theme (the
 * defaults merged in). Needed because the player reports the box only while
 * a line is shown; keep it in step with vn-player/src/layout.rs. A player
 * query for "the box of an empty moment" (behind its own template gate) would
 * let this go. */
export function ghostLineRect(theme: Record<string, any> | null | undefined, told: VisualLayout | null | undefined): Rect | null {
  if (!theme) return null;
  // Without the player's layout (or the web mock's, whose area is given as
  // fractions), the frame is the theme's base size at scale 1.
  const layout = told && told.viewport.w > 0 && told.viewport.h > 0 && told.area.w > 1 && told.area.h > 1 ? told : baseLayout(theme);
  const dialogue = theme.dialogue ?? {};
  const area = layout.area;
  const w = (value: unknown) => Number(value ?? 0) * layout.scale_x;
  const h = (value: unknown) => Number(value ?? 0) * layout.scale_y;
  let px: Rect;
  if (dialogue.mode === "adv") {
    const bandH = Math.min(h(Math.max(0, Number(dialogue.adv?.gradient?.height ?? 0))), area.h);
    px = { x: area.x, y: area.y + area.h - bandH, w: area.w, h: bandH };
  } else {
    const box = dialogue.box ?? {};
    const boxLayout = box.layout ?? {};
    const boxH = Math.min(h(boxLayout.height), Math.max(1, area.h));
    if (box.positioning) {
      const boxW = boxLayout.width != null ? Math.min(w(boxLayout.width), Math.max(1, area.w)) : Math.max(1, area.w);
      px = placeByPositioning(layout, box.positioning as Positioning, boxW, boxH);
    } else {
      const left = w(boxLayout.margin_left);
      const right = w(boxLayout.margin_right);
      const available = Math.max(1, area.w - left - right);
      const boxW = boxLayout.width != null ? Math.min(w(boxLayout.width), available) : available;
      const align = boxLayout.align ?? "center";
      let x = align === "left" ? area.x + left : align === "right" ? area.x + area.w - right - boxW : area.x + left + (available - boxW) * 0.5;
      let y = boxLayout.anchor === "center" ? area.y + (area.h - boxH) * 0.5 : area.y + area.h - h(boxLayout.bottom) - boxH;
      x = Math.min(Math.max(x, area.x), Math.max(area.x, area.x + area.w - boxW));
      y = Math.min(Math.max(y, area.y), Math.max(area.y, area.y + area.h - boxH));
      px = { x, y, w: boxW, h: boxH };
    }
  }
  const { w: vw, h: vh } = layout.viewport;
  return { x: px.x / vw, y: px.y / vh, w: px.w / vw, h: px.h / vh };
}

function baseLayout(theme: Record<string, any>): VisualLayout {
  const w = Math.max(1, Number(theme.screen?.base_width ?? 1280));
  const h = Math.max(1, Number(theme.screen?.base_height ?? 720));
  return { viewport: { w, h }, area: { x: 0, y: 0, w, h }, scaling: "native", scale_x: 1, scale_y: 1, font_scale: 1, base_width: w, base_height: h };
}
