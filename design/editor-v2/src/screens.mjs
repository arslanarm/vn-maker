// Frames 12-17: the look of the whole game, on the same stage.
import { T } from "./i18n.mjs";
import { THEMES, BOX, game, thumb, catImg, bgPic } from "./game.mjs";
import { G, mars, L, cat, boxPanel } from "./story.mjs";
import { allSettings, b, color, cursor, head, ic, pick, row, scopeAll, screensStrip, sec, seg, shell, slide, toggle, val } from "./ui.mjs";

const title = (o) => ({ screen: "title", ...o });
const strip = (on, theme, over) => (g) => screensStrip(g, on, theme, over);
export const styleCards = (on, w = 122) => Object.entries(THEMES).filter(([k]) => k !== "sun").map(([k, t]) => `<div style="width:${w}px"><div class="pic ${k === on ? "sela" : ""}" style="height:${Math.round(w * 0.5625)}px">${game(G.m2({ theme: k }), w / 1280)}</div><div class="cap" style="${k === on ? "color:var(--ink)" : ""}">${t.name}</div></div>`).join("");
export const stylesPanel = (on) => `${head("palette", "Ready-made styles")}${scopeAll("Colours and fonts of every screen")}
  ${sec("", `<div class="grid" style="grid-template-columns:122px 122px;gap:10px">${styleCards(on)}</div>`)}
  ${sec("My styles", `<div class="hint">${T("Save the current look to reuse it in another game.")}</div><div style="display:flex;gap:8px;margin-top:8px">${b("Save this look", { i: "save", s: "flex:1" })}${b("Import", { i: "upload", s: "flex:1" })}</div>`)}`;
export const quickPanel = (corner) => `${head("ellipsis", "Quick bar")}${scopeAll()}
  ${sec("Buttons", [["History", 1], ["Skip", 1], ["Auto", 1], ["Save", 1], ["Load", 0], ["Settings", 1]].map(([n, on]) => `<div class="row" style="min-height:26px;margin-bottom:3px"><span class="mute">${ic("grip-vertical", 14)}</span><label>${T(n)}</label>${toggle(on)}</div>`).join(""))}
  ${sec("Place", `${seg(["In the box", "Free", "Side drawer"], corner ? 1 : 0)}<div style="height:8px"></div>${row("Sticks to", pick(corner ? "Top right corner" : "Dialogue box"))}${row("Space between", slide(30, "6", " px"))}`)}
  ${sec("Look", `${row("Button colour", color("#3a2618"))}${row("Letter size", val("16", { u: "px" }))}`)}${allSettings()}`;
const formRow = (l, c, on) => `<div class="row" style="${on ? "background:var(--all-bg);margin:0 -8px 6px;padding:2px 8px;border-radius:5px" : ""}"><label>${T(l)}</label>${c}<span class="mute">${ic("rotate-ccw", 13)}</span></div>`;
const fields = [["Position", [["Attached to", pick("Bottom", 168)], ["Width", val("1000", { u: "px", w: 168, c: "foca" }), 1], ["Height", val("250", { u: "px", w: 168 })], ["Space below", val("24", { u: "px", w: 168 })], ["Align", pick("Centre", 168)]]],
  ["Background", [["Colour", color("#3a2618")], ["See-through", slide(10, "10", "%")], ["Picture", pick("None", 168)]]],
  ["Border", [["Colour", color("#8a6238")], ["Thickness", val("2", { u: "px", w: 168 })]]],
  ["Space inside", [["Left and right", val("30", { u: "px", w: 168 })], ["Top", val("22", { u: "px", w: 168 })], ["Bottom", val("60", { u: "px", w: 168 })]]]];

export const screenFrames = [
  { id: "12-title-screen", html: () => { const p = { x: 96, y: 330, w: 330 }; return shell({ active: "Screens", top: { tools: false }, stage: title(), dock: strip(0),
    right: `${head("layout-template", "Title buttons")}${scopeAll("The title screen")}${sec("Buttons", ["New game", "Continue", "Load", "Settings", "Quit"].map((n) => `<div class="row" style="min-height:26px;margin-bottom:3px"><span class="mute">${ic("grip-vertical", 14)}</span><label>${T(n)}</label>${toggle(true)}</div>`).join("") + `<div style="margin-top:8px">${b("Add a button", { i: "plus", s: "width:100%" })}</div>`)}${sec("Place", `${seg(["Column", "Row"], 0)}<div style="height:8px"></div>${row("Space between", slide(40, "12", " px"))}`)}${sec("Look", `${row("Colour", color("#3a2618"))}${row("Under the pointer", color("#5a3a20"))}${row("Letters", color("#f6e7cf"))}`)}${allSettings()}`,
    ov: (O) => O.v(96, "lined up with the title") + O.sel({ x: 96, y: 330, w: p.w, h: 318 }, { all: true, label: T("Title buttons"), handles: "w e" }) + O.sel({ x: 96, y: 104, w: 610, h: 88 }, { all: true, dash: true }) + O.cur(300, 470, "grab") }); } },
  { id: "13-quick-bar", html: () => shell({ active: "Screens", top: { tools: false }, stage: G.m2({ quick: "top", quickItems: ["History", "Skip", "Auto", "Save", "Settings"] }), dock: strip(1), right: quickPanel(true),
    ov: (O) => O.v(1256) + O.h(20) + O.sel({ x: 898, y: 14, w: 362, h: 40 }, { all: true, label: `${T("Quick bar")}, ${T("every scene")}`, below: true }) + O.sel({ x: BOX.x + 360, y: 650, w: 512, h: 38 }, { all: true, dash: true }) + O.cur(1070, 30, "grab") }) },
  { id: "14-try-a-style", html: () => shell({ active: "Screens", top: { tools: false }, stage: G.m2({ theme: "paper" }), dock: strip(1, "paper"), right: stylesPanel("paper"),
    ov: () => `<div class="pop bar" style="left:50%;top:14px;transform:translateX(-50%);padding:6px 8px 6px 14px"><span style="margin-right:12px">${T("Trying on")} <b>Paper</b></span>${b("Hold to see before", { i: "eye" })}<span class="d"></span>${b("Cancel")}<span class="b all">${T("Use this style")}</span></div>` }) },
  { id: "15-add-element", html: () => shell({ active: "Screens", top: { tools: false }, stage: title({ noCat: true, extra: `<img src="/examples/last-sunbeam/assets/images/mars_proud.png" style="position:absolute;width:840px;left:500px;top:60px">` }), dock: strip(0),
    right: `<div class="ph"><h3>${T("Add to the title screen")}</h3></div>${sec("Drag onto the screen", [["image", "Picture", "Logo, frame, ornament"], ["square", "Colour block", "Strip or panel behind text"], ["type", "Version label", "Small text in a corner"], ["mouse-pointer-click", "Button", "Extras, Help, History…"]].map(([i, n, d], k) => `<div class="card" style="display:flex;gap:11px;padding:10px 11px;margin-bottom:8px;align-items:center;${k ? "" : "box-shadow:0 0 0 1.5px var(--all)"}">${ic(i, 19)}<span>${T(n)}<br><span class="hint">${T(d)}</span></span></div>`).join(""))}
      ${sec("Whole title screen", `${row("Background", `<span class="f" style="padding-left:3px">${thumb({ bg: "golden" }, 36)}golden</span>`)}${row("Music", pick("Crystal Cave"))}${row("Logo instead of text", b("Choose…"))}`)}
      ${sec("", b("Ready-made styles", { i: "palette", s: "width:100%" }))}`,
    ov: (O) => O.v(1280 * 0.726) + O.sel({ x: 826, y: 210, w: 208, h: 280 }, { all: true, label: T("Picture"), handles: "nw ne sw se", below: true }) + O.cur(930, 380, "grab") }) },
  { id: "16-all-settings", html: () => shell({ active: "Screens", top: { tools: false }, stage: G.m2({ box: { x: 140, w: 1000 } }), dock: strip(1), rightW: 480, rightFull: true,
    right: `<div class="ph"><span class="mute">${ic("chevron-left", 16)}</span><h3>${T("Dialogue box, all settings")}</h3><span class="mute">${ic("x", 16)}</span></div>${scopeAll()}<div class="sec"><div class="f" style="width:100%">${ic("search", 14)}<span style="color:var(--faint)">${T("Find a setting in the whole game")}</span></div></div>${fields.map(([h, rows]) => sec(h, rows.map(([l, c, on]) => formRow(l, c, on)).join(""))).join("")}${sec("", `<div class="row"><label class="mute">${T("More: speaker name, next-line arrow, full-width mode")}</label>${ic("chevron-right", 14)}</div>`)}`,
    ov: (O) => O.sel({ x: 140, y: 446, w: 1000, h: 250 }, { all: true, label: T("Dialogue box"), handles: "nw ne sw se n s e w" })
      + `<i style="position:absolute;left:${O.p(140)};width:${O.p(1000)};top:${O.p(704)};height:2px;background:var(--all)"></i><span class="gl" style="background:var(--all);left:${O.p(590)};top:${O.p(690)}">${T("Width")} 1000 px</span>` }) },
];
