// Frames 12-17: the look of the whole game, on the same stage.
import { T } from "./i18n.mjs";
import { THEMES, BOX, game, thumb, catImg, bgPic } from "./game.mjs";
import { G, mars, L, cat, boxPanel } from "./story.mjs";
import { anchorPad, posPad } from "./controls.mjs";
import { allSettings, b, color, cursor, head, ic, pick, row, scopeAll, screensStrip, sec, seg, shell, slide, toggle, val } from "./ui.mjs";

const title = (o) => ({ screen: "title", ...o });
const strip = (on, theme, over) => (g) => screensStrip(g, on, theme, over);
export const styleCards = (on, w = 122) => Object.entries(THEMES).filter(([k]) => k !== "sun").map(([k, t]) => `<div style="width:${w}px"><div class="pic ${k === on ? "sela" : ""}" style="height:${Math.round(w * 0.5625)}px">${game(G.m2({ theme: k }), w / 1280)}</div><div class="cap" style="${k === on ? "color:var(--ink)" : ""}">${t.name}</div></div>`).join("");
export const stylesPanel = (on) => `${head("palette", "Ready-made styles")}${scopeAll("Colours and fonts of every screen")}
  ${sec("", `<div class="grid" style="grid-template-columns:122px 122px;gap:10px">${styleCards(on)}</div>`)}
  ${sec("My styles", `<div class="hint">${T("Save the current look to reuse it in another game.")}</div><div style="display:flex;gap:8px;margin-top:8px">${b("Save this look", { i: "save", s: "flex:1" })}${b("Import", { i: "upload", s: "flex:1" })}</div>`)}`;
export const quickPanel = (corner) => `${head("ellipsis", "Quick bar")}${scopeAll()}
  ${sec("Buttons", [["History", 1], ["Skip", 1], ["Auto", 1], ["Save", 1], ["Load", 0], ["Settings", 1]].map(([n, on]) => `<div class="row" style="min-height:26px;margin-bottom:3px"><span class="mute">${ic("grip-vertical", 14)}</span><label>${T(n)}</label>${toggle(on)}</div>`).join(""))}
  ${sec("Place", `${seg(["In the box", "Free", "Side drawer"], corner ? 1 : 0)}<div style="height:8px"></div>${row("Sticks to", corner ? anchorPad(2) : pick("Dialogue box"))}${row("Space between", slide(30, "6", " px"))}`)}
  ${sec("Look", `${row("Button colour", color("#3a2618"))}${row("Letter size", slide(14, "16", "px"))}`)}${allSettings()}`;
export const screenFrames = [
  { id: "12-title-screen", html: () => { const p = { x: 96, y: 330, w: 330 }; return shell({ active: "Screens", top: { tools: false }, stage: title(), dock: strip(0),
    right: `${head("layout-template", "Title buttons")}${scopeAll("The title screen")}${sec("Buttons", ["New game", "Continue", "Load", "Settings", "Quit"].map((n) => `<div class="row" style="min-height:26px;margin-bottom:3px"><span class="mute">${ic("grip-vertical", 14)}</span><label>${T(n)}</label>${toggle(true)}</div>`).join("") + `<div style="margin-top:8px">${b("Add a button", { i: "plus", s: "width:100%" })}</div>`)}${sec("Place", `${seg(["Column", "Row"], 0)}<div style="height:8px"></div>${row("Position", posPad(8, 46))}${row("Space between", slide(40, "12", " px"))}`)}${sec("Look", `${row("Colour", color("#3a2618"))}${row("Under the pointer", color("#5a3a20"))}${row("Letters", color("#f6e7cf"))}`)}${allSettings()}`,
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
];
