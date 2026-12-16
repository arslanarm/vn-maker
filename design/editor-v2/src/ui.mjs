// The editor shell and its reusable parts. Every frame is this shell with different contents,
// so a layout change here regenerates every picture.
import { readFileSync } from "node:fs";
import { T, isRu } from "./i18n.mjs";
import { game, thumb } from "./game.mjs";

const cache = {};
export const ic = (name, size = 16) => {
  cache[name] ??= readFileSync(new URL(`../icons/${name}.svg`, import.meta.url), "utf8").replace(/<!--.*?-->\s*/s, "");
  return cache[name].replace(/width="24"/, `width="${size}"`).replace(/height="24"/, `height="${size}"`).replace(/\sclass="[^"]*"/, "");
};
export const b = (label, o = {}) =>
  `<span class="b ${label ? "" : "i"} ${o.c ?? ""}" style="${o.s ?? ""}">${o.i ? ic(o.i, o.z ?? 16) : ""}${label ? T(label) : ""}${o.a ? ic(o.a, 13) : ""}</span>`;
export const sec = (title, body, right = "") => `<div class="sec">${title ? `<h4>${T(title)}<span class="sp"></span>${right}</h4>` : ""}${body}</div>`;
export const row = (label, ctl) => `<div class="row"><label>${T(label)}</label>${ctl}</div>`;
export const val = (v, o = {}) => `<span class="f ${o.c ?? ""}" style="width:${o.w ?? 60}px;justify-content:space-between">${v}${o.u ? `<em>${T(o.u)}</em>` : ""}</span>`;
export const pick = (v, w = 138) => `<span class="f" style="width:${w}px;justify-content:space-between">${T(v)}${ic("chevron-down", 13)}</span>`;
export const color = (hex, c = "") => `<span class="f ${c}" style="width:92px;padding-left:3px"><i class="sw" style="background:${hex}"></i>${hex.slice(1).toUpperCase()}</span>`;
export const slide = (pc, v, u = "", mark) => `<span style="display:flex;align-items:center;gap:10px;width:150px"><span class="sl">${mark ? `<u style="left:${mark}%"></u>` : ""}<i style="width:${pc}%"></i><b style="left:${pc}%"></b></span>${val(v, { u: u.trim() })}</span>`;
export const seg = (items, on) => `<span class="seg">${items.map((x, i) => `<span class="${i === on ? "on" : ""}">${T(x)}</span>`).join("")}</span>`;
export const toggle = (on) => `<i class="tg ${on ? "on" : ""}"></i>`;
export const head = (icon, title, close = true) => `<div class="ph">${ic(icon, 17)}<h3>${T(title)}</h3>${close ? `<span class="mute">${ic("x", 16)}</span>` : ""}</div>`;
export const scopeHere = (s = "Only this moment") => `<div class="scope here">${ic("pin", 14)}<span>${T(s)}</span></div>`;
export const scopeAll = (s = "Every scene in the game") => `<div class="scope all">${ic("globe", 14)}<span>${T(s)}</span></div>`;
export const allSettings = (s = "All settings…") => `<div class="linkrow">${ic("sliders-horizontal", 15)}${T(s)}<span class="sp"></span>${ic("chevron-right", 14)}</div>`;

const CUR = {
  arrow: `<svg width="26" height="30" viewBox="0 0 26 30"><path d="M3 2v21l5.6-4.8 3.7 8.4 4-1.8-3.6-8.2H20z" fill="#fff" stroke="#111" stroke-width="1.6"/></svg>`,
  grab: `<svg width="28" height="28" viewBox="0 0 28 28"><path d="M8 13c-2-1-3.5.6-2.8 2.4l2.6 6C9 24 11 25.500 14 25.500h2.500c3.500 0 6-2.500 6-6V12c0-2-2.700-2.200-3-.4C19.200 9 16 8.800 15.800 11 15.400 8.600 12 8.800 12 11.200 11.600 9.200 8 9.400 8 12z" fill="#fff" stroke="#111" stroke-width="1.6"/></svg>`,
};
export const cursor = (x, y, k = "arrow") => `<span class="cur" style="left:${x}px;top:${y}px">${CUR[k]}</span>`;

export const DIM = {
  std: { W: 1440, H: 900, rail: 64, top: 44, right: 284, sw: 1076, m: 8 },
  small: { W: 1280, H: 720, rail: 48, top: 40, right: 260, sw: 956, m: 8 },
};
export const geom = (size = "std") => {
  const d = DIM[size];
  const S = d.sw / 1280, sh = Math.round(d.sw * 0.5625);
  return { ...d, S, sh, sx: d.rail + d.m, sy: d.top + d.m, dockY: d.top + sh + 2 * d.m, dockH: d.H - d.top - sh - 2 * d.m };
};

// Overlay helpers. Coordinates are game units (1280x720); handles and labels keep screen size.
export const overlay = (S) => {
  const p = (v) => `${(v * S).toFixed(1)}px`;
  const box = (r) => `left:${p(r.x)};top:${p(r.y)};width:${p(r.w)};height:${p(r.h)}`;
  return {
    S, p, box,
    sel(r, { all = false, label, icon, handles = "", dash = false, below = false } = {}) {
      const pos = { nw: "left:-6px;top:-6px", ne: "right:-6px;top:-6px", sw: "left:-6px;bottom:-6px", se: "right:-6px;bottom:-6px", n: "left:calc(50% - 5px);top:-6px", s: "left:calc(50% - 5px);bottom:-6px", w: "left:-6px;top:calc(50% - 5px)", e: "right:-6px;top:calc(50% - 5px)" };
      return `<div class="osel ${dash ? "dash" : ""}" style="--c:var(--${all ? "all" : "here"});${box(r)}">${handles.split(" ").filter(Boolean).map((h) => `<i class="h" style="${pos[h]}"></i>`).join("")}
        ${label ? `<span class="tag" style="left:-2px;${below ? "bottom" : "top"}:-25px">${ic(icon ?? (all ? "globe" : "pin"), 12)}${label}</span>` : ""}</div>`;
    },
    at: (x, y, html, style = "") => `<div style="position:absolute;left:${p(x)};top:${p(y)};${style}">${html}</div>`,
    bar: (x, y, html, style = "") => `<div class="pop bar" style="left:${p(x)};top:${p(y)};${style}">${html}</div>`,
    v: (x, label, faint = "") => `<i class="guide ${faint}" style="left:${p(x)};top:0;bottom:0;width:1px"></i>${label ? `<span class="gl ${faint}" style="left:calc(${p(x)} + 5px);top:8px">${T(label)}</span>` : ""}`,
    h: (y, label, faint = "") => `<i class="guide ${faint}" style="top:${p(y)};left:0;right:0;height:1px"></i>${label ? `<span class="gl ${faint}" style="left:8px;top:calc(${p(y)} + 4px)">${T(label)}</span>` : ""}`,
    cur: (x, y, k) => cursor(x * S, y * S, k),
  };
};

const RAIL = [["clapperboard", "Story"], ["map", "Map"], ["layout-template", "Screens"], ["images", "Library"], ["settings", "Project"]];
function rail(active, problems, g) {
  const it = ([i, l], extra = "") => `<div class="it ${l === active ? "on" : ""}">${ic(i, 19)}<span>${T(l)}</span>${extra}</div>`;
  return `<nav class="rail" style="top:${g.top}px;width:${g.rail}px;bottom:0">${RAIL.map((r) => it(r)).join("")}<div class="sp"></div>${it(["triangle-alert", "Problems"], problems ? `<i class="num" style="font-style:normal">${problems}</i>` : "")}${it(["circle-help", "Help"])}</nav>`;
}
function topbar(o, g) {
  const small = g.W < 1400;
  const tools = o.tools === false ? "" : `<span class="tools">${[["mouse-pointer-2", "Select"], ["scan", "Hotspots"], ["video", "Camera"]].map(([i, l]) => b(small ? "" : l, { i, c: (o.tool ?? "Select") === l ? "on" : "" })).join("")}</span>${b("Add", { i: "plus", c: o.addOn ? "on" : "", a: "chevron-down" })}`;
  return `<header class="top" style="height:${g.top}px"><span class="proj">${o.project ?? T("The Last Sunbeam")}</span>
    ${b(o.saved ? "Saved" : "Save", { i: o.saved ? "check" : "save", c: o.saved ? "q" : "" })}${b("", { i: "undo-2", c: "q" + (o.fresh ? " off" : "") })}${b("", { i: "redo-2", c: "q off" })}
    <span class="sp"></span>${tools}<span class="sp"></span>
    ${b("16:9", { c: "q", a: "chevron-down" })}${b("Play from here", { i: "play", c: "main" })}${b("Export", { i: "share" })}</header>`;
}

/** o: {size, active, problems, top, stage, ov(O), right, dock, over(g)} */
export function shell(o) {
  const g = geom(o.size);
  const O = overlay(g.S);
  const rightW = o.rightW ?? g.right;
  let S = g.S, stageStyle = `left:${g.sx}px;top:${g.sy}px;width:${g.sw}px;height:${g.sh}px`, OO = O;
  if (o.rightW) {
    const sw = g.W - g.rail - rightW - 2 * g.m;
    S = sw / 1280; OO = overlay(S);
    stageStyle = `left:${g.sx}px;top:${g.sy + Math.round((g.sh - sw * 0.5625) / 2)}px;width:${sw}px;height:${Math.round(sw * 0.5625)}px`;
  }
  const stage = o.stage === null ? "" : `<div class="stage" style="${stageStyle}"><div class="clip">${game(o.stage, S)}</div><div class="ov">${o.ov ? o.ov(OO) : ""}</div></div>`;
  const right = o.right ? `<aside class="right" style="top:${g.top}px;width:${rightW}px;height:${o.rightFull ? g.H - g.top : g.dockY - g.top}px">${o.right}</aside>` : "";
  const dock = o.dock ? `<section class="dock" style="left:${g.rail}px;${o.rightFull ? `right:${rightW}px;` : ""}height:${g.dockH}px">${o.dock(g)}</section>` : "";
  return `<div class="app ${o.size === "small" ? "small" : ""}" style="width:${g.W}px;height:${g.H}px">${stage}${o.main ? o.main(g) : ""}${right}${dock}${rail(o.active ?? "Story", o.problems, g)}${topbar(o.top ?? {}, g)}${o.over ? o.over(g) : ""}</div>`;
}

/** Filmstrip: one card per moment (everything that happens before the player has to click). */
export function film(g, { scene, from, moments, on, exits = [], music, insertAt, dockRight = "", fullSteps }) {
  const small = g.W < 1400;
  const cw = small ? 128 : 150, gap = 12, th = Math.round(cw * 0.5625);
  const cards = moments.map((m, i) => `<div class="mo ${i === on ? "on" : ""}" style="left:${i * (cw + gap)}px;width:${cw}px">
      <span class="n">${i + 1}</span><div class="pic ${i === on ? "sel" : ""}" style="height:${th}px">${m.g ? game(m.g, cw / 1280) : ""}${m.bad ? `<span style="position:absolute;right:4px;top:4px;color:var(--bad)">${ic("triangle-alert", 16)}</span>` : ""}</div>
      ${small ? "" : `<div class="tx">${m.who ? `<b>${m.who}</b> ` : ""}${m.t}</div><div class="chips">${(m.chips ?? []).map(([ico, lab, sel]) => `<span class="chip ${sel ? "on" : ""}">${ic(ico, 13)}${lab ? T(lab) : ""}</span>`).join("")}</div>`}</div>`).join("");
  const n = moments.length;
  const x = n * (cw + gap);
  const tail = `<div class="mo" style="left:${x}px;width:${small ? 60 : 92}px"><div style="height:${th}px;border:1.5px dashed #55555a;border-radius:4px;display:grid;place-items:center;color:var(--mute);font-size:11.5px;text-align:center">${ic("plus", 18)}</div>${small ? "" : `<div class="tx">${T("New moment")}</div>`}</div>
    <div class="mo" style="left:${x + (small ? 74 : 108)}px;width:${small ? 210 : 250}px">${small ? "" : `<div class="hint" style="margin-bottom:5px">${T(exits.length ? "Then the story goes to" : "Nothing after this yet")}</div>`}${exits.map((e) => `<div style="display:flex;align-items:center;gap:8px;background:var(--raise);border-radius:5px;padding:3px 8px 3px 3px;margin-bottom:5px">${thumb(e.g, small ? 46 : 54)}<span style="flex:1;font-size:12px;line-height:1.2">${e.t}</span>${ic("arrow-right", 14)}</div>`).join("")}</div>`;
  const ins = insertAt === undefined ? "" : `<span class="ins" style="left:${insertAt * (cw + gap) - gap / 2 - 10}px;top:${th / 2 - 10}px">${ic("plus", 14)}</span>`;
  const tr = music && !small ? `<div class="track" style="left:${music.from * (cw + gap)}px;width:${(music.to - music.from) * (cw + gap) - gap}px;top:${th + 70}px">${ic("music", 12)}${music.t}</div>` : "";
  return `<div class="dh"><span class="b">${scene}${ic("chevron-down", 13)}</span>${from ? `<span class="mute" style="display:flex;gap:6px;align-items:center;font-size:12px">${ic("arrow-left", 13)}${from}</span>` : ""}<span style="flex:1"></span>${dockRight || `<span class="b q">${ic("scroll-text", 14)}${T(fullSteps ? "Show moments" : "Show every step")}</span>${small ? "" : `<span class="b q">${ic("map", 14)}${T("Show on map")}</span>`}`}</div>
    <div class="film" style="top:34px;height:200px">${cards}${tail}${ins}${tr}</div>`;
}

/** Screens strip: the same dock, one card per game screen. */
export function screensStrip(g, on, theme, over) {
  const names = [["Title", "title"], ["In the game", null], ["Pause", "pause"], ["Save", "save"], ["Load", "load"], ["Settings", "settings"], ["Help", "help"], ["Extras", "extras"], ["Splash", "splash"]];
  const cw = 138;
  const inGame = { bg: "morning", sprites: [{ k: "morning" }], name: T("Mars"), text: T("The day begins with betrayal.") };
  return `<div class="dh"><b style="font-weight:600">${T("Screens of your game")}</b><span style="flex:1"></span><span class="b q">${ic("eye", 14)}${T("Show hidden screens")}</span></div>
    <div class="film" style="top:40px;height:190px">${names.map(([n, s], i) => `<div class="mo ${i === on ? "on" : ""}" style="left:${i * (cw + 12)}px;width:${cw}px"><div class="pic ${i === on ? "sel" : ""}" style="height:78px;${i === on ? "box-shadow:0 0 0 2px var(--all)" : ""}">${game({ ...(s ? { screen: s } : inGame), theme, over }, cw / 1280)}</div><div class="tx" style="height:17px">${T(n)}</div></div>`).join("")}</div>
    ${on === 1 ? `<div style="position:absolute;left:${12 + cw + 12}px;top:148px;display:flex;gap:6px;align-items:center"><span class="hint">${T("Show it with")}</span>${["Dialogue", "Choices", "Caption", "Toast", "History", "Hotspots"].map((s, i) => `<span class="chip ${i ? "" : "on"}" style="${i ? "" : "background:var(--all);color:#2b0d40"}">${T(s)}</span>`).join("")}</div>` : ""}`;
}
export { isRu };
