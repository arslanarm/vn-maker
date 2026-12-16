// The control vocabulary: one control per kind of property. Every panel uses these and nothing else.
import { T } from "./i18n.mjs";
import { game } from "./game.mjs";
import { ic, val } from "./ui.mjs";

/** Label with a "changed here" dot; `tip` prints the hint under it (roomy forms only). */
export const prop = (label, ctl, o = {}) =>
  `<div class="row ${o.on ? `hot ${o.here ? "h" : ""}` : ""} ${o.tip ? "two" : ""}"><label>${o.changed ? `<i class="dot ${o.here ? "h" : ""}"></i>` : ""}${T(label)}${o.tip ? `<small>${T(o.tip)}</small>` : ""}</label>${ctl}${o.reset ? `<span class="rs" style="${o.changed ? "" : "visibility:hidden"}">${ic("rotate-ccw", 12)}</span>` : ""}</div>`;
/** Fixed place at the bottom of the panel that explains the setting under the pointer. */
export const hintBar = (title, text, range = "") =>
  `<div class="hb"><b>${T(title)}</b>${range ? `<em>${T(range)}</em>` : ""}<p>${T(text)}</p></div>`;
export const swatch = (hex, o = {}) => `<span class="f ${o.c ?? ""}" style="width:${o.w ?? 92}px;padding-left:3px"><i class="sw" style="background:${hex}"></i>${hex.slice(1).toUpperCase()}</span>`;
export const line = (hex, w) => `<span style="display:flex;gap:4px">${swatch(hex)}${val(w, { u: "px", w: 54 })}</span>`;
export const fontPick = (name, css, o = {}) => `<span class="f ${o.c ?? ""}" style="width:${o.w ?? 150}px;justify-content:space-between"><span style="font-family:${css};font-size:14px">${name}</span>${ic("chevron-down", 13)}</span>`;
export const assetPick = (inner, name, w = 150) => `<span class="f" style="width:${w}px;padding-left:2px"><span class="pic" style="width:34px;height:19px;flex:none;display:grid;place-items:center;color:var(--faint)">${inner}</span><span style="flex:1">${T(name)}</span>${ic("chevron-down", 13)}</span>`;
export const anchorPad = (on) => `<span class="ap">${Array.from({ length: 9 }, (_, i) => `<i class="${i === on ? "on" : ""}"></i>`).join("")}</span>`;
const axis = (a, v, c) => `<span class="f ${c}" style="width:66px"><em>${a}</em><span style="flex:1;text-align:right">${v}</span><em>%</em></span>`;
/** A small stage with a point in it. `foc` outlines both numbers while the thing is dragged. */
export const posPad = (x, y, foc = "") => `<span style="display:flex;gap:6px;align-items:center"><span class="pp"><u style="left:${x}%"></u><u class="h" style="top:${y}%"></u><b style="left:${x}%;top:${y}%"></b></span><span style="display:grid;gap:3px">${axis("↔", x, foc)}${axis("↕", y, foc)}</span></span>`;
export const insetPad = (top, right, bottom, left, hot) => `<span class="ins4">${[["t", top], ["l", left], ["r", right], ["b", bottom]].map(([k, v]) => `<span class="f ${hot === k ? "foca" : ""}" style="grid-area:${k}">${v}</span>`).join("")}<i style="grid-area:c">Aa</i></span>`;
export const EASES = [["Even", "M3 19L31 3"], ["Smooth", "M3 19C14 19 20 3 31 3"], ["Slow end", "M3 19C8 6 16 3 31 3"], ["Slow start", "M3 19C18 19 26 16 31 3"]];
export const easeCurve = (d, sel) => `<span class="ec ${sel ? "on" : ""}"><svg width="34" height="22" viewBox="0 0 34 22"><path d="${d}" fill="none" stroke="currentColor" stroke-width="2"/></svg></span>`;
export const ease = (on) => `<span style="display:flex;gap:2px">${EASES.map(([, d], i) => easeCurve(d, i === on)).join("")}</span>`;
export const stepper = (v) => `<span style="display:flex;gap:2px"><span class="b i">−</span><span class="f" style="width:36px;justify-content:center">${v}</span><span class="b i">+</span></span>`;
export const bgThumb = (k) => game({ bg: k }, 34 / 1280);
