// Frames 16 and 25-28: the full form, the inspector, the font picker, search and the control vocabulary.
import { T } from "./i18n.mjs";
import { G, boxPanel, moments, storyDock } from "./story.mjs";
import { b, ic, pick, scopeAll, screensStrip, sec, seg, shell, slide, toggle, val } from "./ui.mjs";
import { anchorPad, assetPick, bgThumb, EASES, easeCurve, fontPick, hintBar, insetPad, line, posPad, prop, stepper, swatch } from "./controls.mjs";

const box = { x: 140, y: 446, w: 1000, h: 250 };
const SERIF = "Game,serif";
const W = 190;
const strip = (g) => screensStrip(g, 1);
const selected = (O) => O.sel(box, { all: true, label: `${T("Dialogue box")}, ${T("every scene")}`, handles: "nw ne sw se n s e w" });
const band = (O, r, t) => `<div style="position:absolute;${O.box(r)};background:#dba0ff59;display:grid;place-items:center;color:#fff;font-weight:700;font-size:12px;text-shadow:0 1px 2px #000">${t}</div>`;
const searchBox = (text, typed) => `<div class="sec"><div class="f ${typed ? "foca" : ""}" style="width:100%">${ic("search", 13)}${typed ? `<span>${text}<i class="caret"></i></span><span style="flex:1"></span>${ic("x", 13)}` : `<span style="color:var(--faint)">${T(text)}</span>`}</div></div>`;
const sl = (pc, v, u) => `<span style="display:flex;width:${W}px;gap:10px;align-items:center"><span class="sl"><i style="width:${pc}%"></i><b style="left:${pc}%"></b></span>${val(v, { u, w: 64 })}</span>`;
const wide = (c, center) => `<span style="width:${W}px;${center ? "display:grid;justify-content:center" : ""}">${c}</span>`;
const P = (label, ctl, tip, o = {}) => prop(label, ctl, { tip, reset: 1, ...o });

const full = () => `<div class="ph"><span class="mute">${ic("chevron-left", 15)}</span><h3>${T("Dialogue box, all settings")}</h3><span class="mute">${ic("x", 15)}</span></div>${scopeAll()}${searchBox("Find a setting in the whole game")}
  ${sec("Place", P("Sticks to", wide(seg(["Bottom", "Middle"], 0)), "Which part of the screen holds the box") + P("Width", sl(78, "1000", "px"), "How far it reaches across the screen", { on: 1, changed: 1 }) + P("Height", sl(35, "250", "px"), "Taller boxes fit more lines") + P("Space below", sl(12, "24", "px"), "Gap between the box and the screen edge"))}
  ${sec("Background", P("Colour", swatch("#3a2618", { w: W }), "The fill behind the words", { changed: 1 }) + P("See-through", sl(10, "10", "%"), "0 hides the picture behind, 100 shows it fully") + P("Picture frame", assetPick(ic("image", 13), "None", W), "Your own drawing instead of a plain box"))}
  ${sec("Border", P("Border line", wide(line("#8a6238", "2")), "Colour and thickness. 0 removes it"))}
  ${sec("Space inside", P("Edges", wide(insetPad(22, 30, 60, 30), 1), "Gap between the edge and the words on each side"))}
  ${sec("Letters", P("Font", fontPick("Liberation Serif", SERIF, { w: W }), "For every line a character says") + P("Letter size", sl(40, "30", "px"), "About 60 letters fit on one line now") + P("Text colour", swatch("#f6e7cf", { w: W }), "Easy to read on this background"))}
  ${sec("", `<div class="row"><label class="mute">${T("More: speaker name, next-line arrow, full-width mode")}</label>${ic("chevron-right", 14)}</div>`)}`;

const result = (name, where, ctl, on) => `<div class="res ${on ? "on" : ""}"><span style="flex:1">${name}<small>${where}</small></span>${ctl}</div>`;
const cell = ([title, use, body]) => `<div class="ce"><h4>${title}</h4><p>${use}</p>${body}</div>`;
const found = (title, rows) => `<div class="sec" style="padding:6px 0"><h4 style="padding:0 10px">${title}</h4>${rows}</div>`;

export const inspectorFrames = [
  ...["en", "ru"].map((lang) => ({ id: `16-all-settings${lang === "ru" ? "-ru" : ""}`, lang, html: () => shell({ active: "Screens", top: { tools: false }, stage: G.m2({ box }), dock: strip, rightW: 480, rightFull: true, right: full(),
    ov: (O) => selected(O) + `<i style="position:absolute;left:${O.p(140)};width:${O.p(1000)};top:${O.p(704)};height:2px;background:var(--all)"></i><span class="gl" style="background:var(--all);left:${O.p(590)};top:${O.p(690)}">${T("Width")} 1000 px</span>` }) })),
  ...["en", "ru"].map((lang) => ({ id: `25-inspector${lang === "ru" ? "-ru" : ""}`, lang, html: () => shell({ stage: G.m2({ box }), right: boxPanel({ w: "1000", inset: 1 }), dock: storyDock(1, { moments: moments({ box }) }),
    ov: (O) => selected(O) + band(O, { x: 142, y: 448, w: 996, h: 22 }, "22") + band(O, { x: 142, y: 634, w: 996, h: 60 }, "60") + band(O, { x: 142, y: 470, w: 30, h: 164 }, "30") + band(O, { x: 1108, y: 470, w: 30, h: 164 }, "30") }) })),
  { id: "26-font-picker", html: () => shell({ stage: G.m2({ box }), right: boxPanel({ w: "1000", font: 1 }), dock: storyDock(1, { moments: moments({ box }) }), ov: selected,
    over: () => `<div class="pop" style="right:292px;top:150px;width:310px;overflow:hidden"><div class="ph"><h3>Font for dialogue</h3><span class="mute">${ic("x", 15)}</span></div>
      ${[["Liberation Serif", SERIF, "In use. Has every letter of your story.", 1], ["Golos Text", "Golos,sans-serif", "Has every letter of your story."]].map(([n, f, d, on]) => `<div class="res ${on ? "on" : ""}"><span style="flex:1"><span style="font-family:${f};font-size:18px;line-height:24px">The day begins with betrayal.</span><small>${n}. ${d}</small></span>${on ? ic("check", 15) : ""}</div>`).join("")}
      <div class="sec" style="border-top:1px solid var(--line);border-bottom:0">${b("Add a font file…", { i: "upload", s: "width:100%" })}<div class="hint" style="margin-top:5px">The editor also asks for the font's licence text, because the font travels with your game.</div></div></div>` }) },
  { id: "27-find-a-setting", html: () => shell({ active: "Screens", top: { tools: false }, stage: G.m2({ box }), dock: strip, rightW: 480, rightFull: true,
    right: `<div class="ph"><span class="mute">${ic("chevron-left", 15)}</span><h3>Find a setting</h3><span class="mute">${ic("x", 15)}</span></div>${searchBox("margin", 1)}
      ${found("On the stage now", result("Space below", "Dialogue box › Place", sl(12, "24", "px"), 1) + result("Space inside", "Dialogue box", wide(insetPad(22, 30, 60, 30), 1)) + result("Space between buttons", "Quick bar › Place", sl(30, "6", "px")))}
      ${found("On other screens", result("Space between answers", "Choices › Place", sl(28, "14", "px")) + result("Space between buttons", "Title screen › Title buttons", sl(40, "12", "px")) + result("Space between slots", "Save and Load › Slots", sl(45, "20", "px")))}
      <div class="sec hint" style="border:0">“Margin”, “padding” and “gap” all find the settings called “space”. Change a value right here, or press Enter to open its place.</div>${hintBar("Space below", "Gap between the dialogue box and the bottom of the screen.", "0 to 200 px")}`,
    ov: (O) => selected(O) + band(O, { x: 140, y: 696, w: 1000, h: 24 }, "24") }) },
  { id: "28-controls", html: () => `<div class="sheet"><h1>One control for each kind of setting</h1><p class="lead">Every panel is built from these. Typing is always possible, but never the only way. Drawn at real size.</p><div class="cells">${[
    ["Amount with limits", "Letter size, see-through, volume, zoom. Drag the slider or the number, or type.", prop("Letter size", slide(40, "30", "px"))],
    ["Size of a thing on the stage", "A mark at 100%, its usual size. Corners on the stage do the same.", prop("Size", slide(43, "130", "%", 33))],
    ["Exact amount", "No useful limits. Drag the number sideways. Arrows change it by 1, Shift+arrows by 10.", prop("Pictures per second", val("12", { c: "foca" }))],
    ["Small count", "Columns, rows, pages.", prop("Columns", stepper(3))],
    ["Colour", "Opens a picker with the colours already in your game.", prop("Colour", swatch("#3a2618")) + `<div style="display:flex;gap:4px;margin-top:6px">${["#3a2618", "#8a6238", "#ffcf8a", "#f6e7cf", "#5a3a20"].map((c) => `<i class="sw" style="background:${c}"></i>`).join("")}</div>`],
    ["Border", "It is one thing, so its colour and thickness sit together.", prop("Border", line("#8a6238", "2"))],
    ["Two to four options", "All of them are visible at once.", prop("Sticks to", `<span style="width:150px">${seg(["Bottom", "Middle"], 0)}</span>`)],
    ["Five or more options", "A list, or small pictures when the options look different (frame 08).", prop("Movement", pick("Wave", 150))],
    ["Yes or no", "A switch. It acts at once.", prop("A click can skip it", toggle(true))],
    ["Corner or edge", "Nine places. The thing stays there on any screen size.", prop("Sticks to", anchorPad(2))],
    ["Free place", "A small stage. Drag the point here, or drag the thing itself (frame 02).", prop("Place", posPad(64, 48))],
    ["Space inside", "Four numbers where they act. The same bands light up on the stage.", prop("Space inside", insetPad(22, 30, 60, 30))],
    ["Font", "Names are drawn in their own letters. The list shows your own text (frame 26).", prop("Font", fontPick("Liberation Serif", SERIF))],
    ["Picture, sound or character", "A thumbnail, never a file path. Files can be dropped on it.", prop("Background", assetPick(bgThumb("golden"), "golden"))],
    ["Time", "Always in seconds.", prop("Time", slide(38, "0.4", "s"))],
    ["Pace", "The shape of the movement. Pointing at one plays it on the stage.", `<div style="display:flex;gap:14px">${EASES.map(([n, d], i) => `<span style="text-align:center;font-size:11.5px;color:var(--mute)"><span style="display:grid;justify-content:center">${easeCurve(d, i === 1)}</span>${n}</span>`).join("")}</div>`],
    ["Words", "Typed on the stage. A text field is used only for names and titles.", prop("Name", `<span class="f" style="width:150px">Mars</span>`)],
    ["Changed, and switched off", "A dot means changed; the arrow puts it back. Faded means no effect now, and the hint says why.", prop("Letter size", slide(40, "30", "px"), { changed: 1, reset: 1 }) + `<div style="opacity:.45">${prop("Picture frame", assetPick(ic("image", 13), "None"))}</div>`],
  ].map(cell).join("")}</div></div>` },
];
