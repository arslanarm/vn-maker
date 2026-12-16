// Frames 01-12 and the story data every frame shares.
import { T } from "./i18n.mjs";
import { catRect, catResized, catImg, game, thumb, THEMES, BOX } from "./game.mjs";
import { assetPick, ease, fontPick, hintBar, insetPad, line, posPad, prop, swatch } from "./controls.mjs";
import { allSettings, b, color, cursor, film, head, ic, pick, row, scopeAll, scopeHere, sec, seg, shell, slide, toggle, val } from "./ui.mjs";

export const cat = (k = "morning", x = 0.5, op = 1, more = {}) => ({ k, x, op, ...more });
export const L = {
  l1: () => T("Morning light. The house is still asleep."),
  l2: () => T("The sunbeam has moved three centimetres to the left. The day begins with betrayal."),
  l3: () => T("I will have to look into this personally."),
  c1: () => T("Lie back down in the sunbeam"),
  c2: () => T("Check whether the door is open"),
};
export const mars = () => T("Mars");
export const G = {
  m1: (o) => ({ bg: "morning", text: L.l1(), ...o }),
  m2: (o) => ({ bg: "morning", sprites: [cat()], name: mars(), text: L.l2(), ...o }),
  m3: (o) => ({ bg: "morning", sprites: [cat("proud")], name: mars(), text: L.l3(), ...o }),
  m4: (o) => ({ bg: "morning", sprites: [cat("proud")], choices: [L.c1(), L.c2()], ...o }),
  sun: (o) => ({ bg: "golden", sprites: [cat("morning", 0.42)], name: mars(), text: T("Why chase the sun when you can be part of it?"), ...o }),
  hall: (o) => ({ bg: "hall", sprites: [cat("proud", 0.36)], name: mars(), text: T("There is a whole world out there. It smells suspiciously tasty."), ...o }),
  end1: (o) => ({ bg: "evening", text: T("Ending 1: Eternal noon"), ...o }),
};
export const moments = (o = {}) => [
  { g: G.m1(o), t: L.l1(), chips: [["image"], ["music"], ["sparkles"]] },
  { g: G.m2(o), who: mars(), t: L.l2(), chips: [["log-in", "Mars", o.sel === 1]] },
  { g: G.m3(o), who: mars(), t: L.l3(), chips: [["user-round", "proud"], ["video"]] },
  { g: G.m4(o), who: T("Choice"), t: `${L.c1()} / ${L.c2()}`, chips: [["split", "2 ways"]] },
];
export const exits = () => [{ g: G.sun(), t: T("In the Sunbeam") }, { g: G.hall(), t: T("Behind the Door") }];
export const storyDock = (on, extra = {}) => (g) =>
  film(g, { scene: T("Morning"), from: T("Start of the story"), moments: extra.moments ?? moments(), on, exits: extra.exits ?? exits(), music: { from: 0, to: 4, t: "Crystal Cave" }, ...extra });

// ---- right panel contents -------------------------------------------------------------
const tile = (inner, label, w = 122, h = 69) => `<div style="width:${w}px"><div class="pic" style="height:${h}px">${inner}</div><div class="cap">${label}</div></div>`;
const bgTile = (k, label) => tile(game({ bg: k }, 122 / 1280), label);
export const faceTile = (k, label, sel, w = 78) => `<div style="width:${w}px"><div class="pic ${sel ? "sel" : ""}" style="height:${w}px;background:#3a3a3f"><img src="${catImg(k)}" style="position:absolute;width:${w * 2.2}px;left:${k === "proud" ? -w * 0.65 : -w * 0.5}px;top:${k === "proud" ? -w * 0.36 : -w * 0.1}px"></div><div class="cap">${T(label)}</div></div>`;
export const shelf = (o = {}) => `<div class="ph"><h3>${T("Put on the stage")}</h3>${b("Import", { i: "upload" })}</div>
  <div class="sec"><div class="seg" style="margin-bottom:9px">${["Pictures", "Characters", "Sound"].map((s, i) => `<span class="${i === (o.tab ?? 0) ? "on" : ""}">${T(s)}</span>`).join("")}</div><div class="f" style="width:100%;color:var(--faint)">${ic("search", 14)}${T("Search")}</div></div>
  ${sec("Backgrounds", `<div class="grid" style="grid-template-columns:122px 122px;gap:10px">${bgTile("morning", "morning")}${bgTile("golden", "golden")}${bgTile("hall", "door")}${bgTile("evening", "evening")}</div>`)}
  ${sec("Characters", `<div style="display:flex;gap:10px">${faceTile("morning", "Mars, calm")}${faceTile("proud", "Mars, proud")}</div>`)}
  <div class="sec hint" style="border:0">${T("Drag onto the picture, or press Enter to add to this moment.")}</div>`;
export const charPanel = (sel = "morning", at = { x: 50, y: 56, size: 100 }) => `${head("user-round", "Mars")}${scopeHere("From this moment until Mars leaves")}
  ${sec("Expression", `<div style="display:flex;gap:9px">${faceTile("morning", "calm", sel === "morning")}${faceTile("proud", "proud", sel === "proud")}<div style="width:78px;height:78px;border:1.5px dashed #55555a;border-radius:4px;display:grid;place-items:center;color:var(--mute)">${ic("plus")}</div></div>`)}
  ${sec("Place and size", `${seg(["Left", "Centre", "Right", "Free"], at.x === 50 && at.y === 56 ? 1 : 3)}<div style="height:5px"></div>${prop("Place", posPad(at.x, at.y, at.act === "move" ? "foc" : ""), { on: at.act === "move", here: 1 })}${prop("Size", slide(at.size / 3, String(at.size), "%", 33), { on: at.act === "size", here: 1, changed: at.size !== 100 })}`, `<span class="mute" style="display:inline-flex;gap:4px;align-items:center;font-weight:500">${ic("rotate-ccw", 12)}${T("Usual place")}</span>`)}
  ${sec("How Mars enters", `${row("Effect", pick("Fade in"))}${row("Time", slide(38, "0.4", " s"))}`, `<span class="b" style="height:22px;font-size:12px;padding:0 7px">${ic("play", 12)}${T("Watch")}</span>`)}
  ${sec("", `${b("Leaves at this moment", { i: "log-out", s: "width:100%;justify-content:flex-start" })}`)}${at.act === "size" ? hintBar("Size", "100% is the usual height. Drag a corner on the stage, the picture never stretches.", "10 to 300%") : hintBar("Place", "Where the feet are on the screen. Arrow keys move by 1 px, with Shift by 10.")}${allSettings()}`;
export const textPanel = () => `${head("message-square", "Line")}${scopeHere()}
  ${sec("Who speaks", `<div class="f" style="width:100%;height:36px"><span class="pic" style="width:26px;height:26px;background:#3a3a3f;flex:none"><img src="${catImg("morning")}" style="position:absolute;width:58px;left:-13px;top:-3px"></span><span style="flex:1">${mars()}</span>${ic("chevron-down", 13)}</div>`)}
  ${sec("Shown as", seg(["Dialogue box", "Caption"], 0))}
  ${sec("Selected words", `${row("Size", slide(50, "100", "%"))}${row("Colour", color("#ffcf8a"))}${row("Movement", pick("Wave"))}${row("Typing speed", pick("Normal"))}`)}
  ${sec("", `<div class="hint">${T("The same speaker colour and font are used in every scene.")}<br><span style="color:var(--all);font-weight:500;display:inline-flex;gap:5px;align-items:center;margin-top:5px">${ic("globe", 13)}${T("Style the dialogue box")}</span></div>`)}${allSettings()}`;
const boxHint = (o) => o.inset ? hintBar("Space inside", "Gap between the edge and the words. More at the bottom leaves room for the quick bar.", "0 to 200 px")
  : o.font ? hintBar("Font", "Used for every line a character says. Names and buttons can have their own.")
    : o.foc ? hintBar("Colour", "The fill behind the words.")
      : hintBar("Width", "How far the box reaches across the screen. You can also drag its sides on the stage.", "200 to 1280 px");
/** The 12 settings of the dialogue box; the one in use is explained at the bottom. */
export const boxPanel = (o = {}) => `${head("square", "Dialogue box")}${scopeAll()}
  ${sec("Look", prop("Colour", swatch(o.color ?? "#3a2618", { c: o.foc ? "foca" : "" }), { changed: !!o.color, on: o.foc }) + prop("See-through", slide(10, "10", "%")) + prop("Border", line(o.bd ?? "#8a6238", "2")) + prop("Picture frame", assetPick(ic("image", 13), "None")))}
  ${sec("Letters", prop("Font", fontPick("Liberation Serif", "Game,serif", { c: o.font ? "foca" : "" }), { on: o.font }) + prop("Letter size", slide(40, "30", "px")) + prop("Text colour", swatch("#f6e7cf")) + prop("Name colour", swatch(o.nm ?? "#ffcf8a")))}
  ${sec("Place", prop("Sticks to", `<span style="width:150px">${seg(["Bottom", "Middle"], 0)}</span>`) + prop("Width", slide(o.w ? 78 : 96, o.w ?? "1232", "px"), { changed: !!o.w, on: o.w && !o.inset && !o.font && !o.foc }) + prop("Height", slide(35, "250", "px")) + prop("Space inside", insetPad(22, 30, 60, 30, o.inset ? "b" : ""), { on: o.inset }))}
  ${boxHint(o)}${allSettings()}`;

export const textBar = (O, x, y) => O.bar(x, y, ["bold", "italic", "underline"].map((i) => b("", { i })).join("") + `<span class="d"></span>${b("", { i: "palette" })}${b("Size", { a: "chevron-down" })}${b("Movement", { i: "waves", a: "chevron-down" })}${b("Pause", { i: "timer" })}`);
const boxR = { ...BOX };

export const storyFrames = [
  { id: "01-story-overview", html: () => shell({ stage: G.m2(), right: shelf(), dock: storyDock(1), top: { saved: true } }) },
  ...["en", "ru"].map((lang) => ({ id: `02-drag-character${lang === "ru" ? "-ru" : ""}`, lang, html: () => {
    const now = cat("morning", 0.64, 1, { y: 0.84 });
    const g = G.m2({ sprites: [cat("morning", 0.5, 0.28), now] });
    return shell({ stage: g, right: charPanel("morning", { x: 64, y: 48, size: 100, act: "move" }), dock: storyDock(1, { moments: moments().map((m, i) => i === 1 ? { ...m, g: { ...m.g, sprites: [now] } } : m) }),
      ov: (O) => { const r = catRect("morning", 0.64, 0.84), was = catRect("morning", 0.5);
        return O.v(640, "centre", "faint") + O.h(was.y + was.h, "usual height", "faint") + O.sel(r, { label: mars(), icon: "user-round", handles: "nw ne sw se" }) + `<span class="gl" style="left:${O.p(r.x + r.w)};top:${O.p(r.y + r.h)};margin:8px 0 0 8px;background:#fff;color:#111">↔ 64%&ensp;↕ 48%</span>` + O.cur(r.x + r.w / 2 - 6, r.y + 150, "grab"); } });
  } })),
  ...["en", "ru"].map((lang) => ({ id: `02b-resize-character${lang === "ru" ? "-ru" : ""}`, lang, html: () => {
    const p = catResized("morning", 1.3), now = cat("morning", p.x, 1, { y: p.y, s: p.s });
    return shell({ stage: G.m2({ sprites: [now] }), right: charPanel("morning", { x: 50, y: 56, size: 130, act: "size" }), dock: storyDock(1, { moments: moments().map((m, i) => i === 1 ? { ...m, g: { ...m.g, sprites: [now] } } : m) }),
      ov: (O) => { const r = catRect("morning", p.x, p.y, p.s), was = catRect("morning");
        return O.h(was.y + was.h, "feet stay here") + O.sel(was, { dash: true }) + O.sel(r, { label: mars(), icon: "user-round", handles: "nw ne sw se", below: true }) + `<span class="gl" style="left:${O.p(r.x + r.w)};top:${O.p(r.y)};margin:-4px 0 0 26px;background:#fff;color:#111">130%</span>` + O.cur(r.x + r.w - 4, r.y - 2); } });
  } })),
  ...["en", "ru"].map((lang) => ({ id: `03-edit-text-in-place${lang === "ru" ? "-ru" : ""}`, lang, html: () => {
    const full = L.l2(), w = T("betrayal");
    const g = G.m2({ text: full.replace(w, `<mark>${w}</mark><i class="caret"></i>`) });
    return shell({ stage: g, right: textPanel(), dock: storyDock(1), ov: (O) => O.sel({ x: 46, y: 496, w: 1188, h: 104 }, { label: T("Line"), icon: "message-square", below: true }) + textBar(O, 300, 408)
      + O.at(1000, 612, `<span class="tag" style="position:static;background:#000c;color:#fff;font-weight:500"><span class="kbd">Enter</span>${T("next line")}</span>`) });
  } })),
  ...["en", "ru"].map((lang) => ({ id: `04-dialogue-box-everywhere${lang === "ru" ? "-ru" : ""}`, lang, html: () => {
    const box = { x: 140, y: 446, w: 1000, h: 250 };
    const over = {};
    return shell({ stage: G.m2({ box, over }), right: boxPanel({ w: "1000" }), dock: storyDock(1, { moments: moments({ box, over }) }),
      ov: (O) => O.v(640, "centre") + O.sel(boxR, { all: true, dash: true }) + O.sel(box, { all: true, label: `${T("Dialogue box")}, ${T("every scene")}`, handles: "nw ne sw se n s e w" }) + `<span class="gl" style="left:calc(${O.p(1140)} - 46px);top:${O.p(420)};background:#fff;color:#111">1000 px</span>` + O.cur(1134, 566) });
  } })),
  { id: "05-choices-on-stage", html: () => shell({ stage: G.m4({ choices: [L.c1(), `${L.c2()}<i class="caret"></i>`], hot: 1 }), dock: storyDock(3),
    right: `${head("split", "Choice")}${scopeHere()}${sec("Answers", [[L.c1(), "In the Sunbeam", G.sun()], [L.c2(), "Behind the Door", G.hall()]].map(([t, to, g], i) => `<div class="card" style="padding:9px;margin-bottom:8px;${i ? "box-shadow:0 0 0 1.5px var(--here)" : ""}"><div style="display:flex;gap:7px"><span class="mute">${ic("grip-vertical", 15)}</span><span style="line-height:1.35">${t}</span></div><div style="display:flex;align-items:center;gap:8px;margin-top:8px">${ic("arrow-right", 14)}${thumb(g, 50)}<span style="flex:1">${T(to)}</span></div></div>`).join("") + b("Add an answer", { i: "plus", s: "width:100%" }))}
      ${sec("The second answer also", `${row("Remember", `<span class="f">${T("went to the door")}</span>`)}${row("Show it only if", pick("Always", 118))}`)}${allSettings()}`,
    ov: (O) => O.sel({ x: 260, y: 262, w: 760, h: 58 }, { handles: "" }) + [0, 1].map((i) => O.at(1032, 190 + i * 72 + 12, `<span class="b ${i ? "here" : ""}" style="box-shadow:0 2px 8px #000a">${ic("arrow-right", 14)}${i ? T("Behind the Door") : T("In the Sunbeam")}</span>`)).join("")
      + O.at(260, 336, `<span class="b" style="background:#000b;border:1.5px dashed #bbb">${ic("plus", 14)}${T("Answer")}</span>`)
      + `<div class="pop menu" style="left:${O.p(800)};top:${O.p(316)};width:270px"><div class="mh">${T("Where does this answer lead?")}</div>${[["In the Sunbeam", G.sun()], ["Behind the Door", G.hall()]].map(([t, g], i) => `<div class="mi ${i ? "on" : ""}" style="height:38px">${thumb(g, 50)}${T(t)}<span class="sp"></span>${i ? ic("check", 15) : ""}</div>`).join("")}<div class="mi">${ic("skip-forward", 15)}${T("Just continue here")}</div><div class="mi">${ic("plus", 15)}${T("New scene")}</div></div>` }) },
  { id: "06-drop-from-shelf", html: () => shell({ stage: G.m2(), right: shelf(), dock: storyDock(1),
    ov: (O) => `<div class="drop" style="inset:10px;place-items:start center;padding-top:26px"><span class="b here lg">${ic("image", 17)}${T("Change the background from this moment on")}</span></div>` ,
    over: () => `<div class="pic" style="position:absolute;left:800px;top:300px;width:150px;height:84px;z-index:39;box-shadow:0 10px 30px #000c,0 0 0 2px #fff">${game({ bg: "golden" }, 150 / 1280)}</div>${cursor(900, 350, "grab")}` }) },
  { id: "07-add-between-moments", html: () => shell({ stage: G.m2(), right: shelf(), dock: storyDock(1, { insertAt: 2 }), top: {},
    over: (g) => `<div class="pop menu" style="left:${g.rail + 130}px;bottom:${g.dockH - 62}px;width:560px;padding:8px"><div class="mh" style="padding-top:2px">${T("Add after moment 2")}</div><div style="display:grid;grid-template-columns:1fr 1fr 1fr;gap:0 6px">${[
      ["The player clicks through", [["message-square", "Line"], ["split", "Choice"], ["mouse-pointer-click", "Hotspots"], ["type", "Caption"]]],
      ["On the picture", [["image", "Background"], ["user-round", "Character enters"], ["log-out", "Character leaves"], ["images", "Picture on top"]]],
      ["Feeling and logic", [["music", "Music"], ["volume-2", "Sound"], ["video", "Camera"], ["sparkles", "Blur, dim, tint"], ["vibrate", "Shake"], ["flag", "Remember something"]]]]
      .map(([h, items], c) => `<div><div class="mh">${T(h)}</div>${items.map(([i, l], k) => `<div class="mi ${c === 0 && k === 0 ? "on" : ""}">${ic(i, 15)}${T(l)}</div>`).join("")}</div>`).join("")}</div></div>` }) },
  { id: "08-how-it-appears", html: () => shell({ stage: G.m2({ sprites: [cat("morning", 0.46, 0.55)], text: undefined }), dock: storyDock(1, { moments: moments({ sel: 1 }) }),
    right: `${head("log-in", "Mars enters")}${scopeHere("Plays once, when this moment starts")}${sec("Effect", `<div class="grid" style="grid-template-columns:repeat(3,78px);gap:9px">${["Cut", "Fade", "Slide left", "Slide right", "Zoom", "Wipe"].map((n, i) => `<div><div class="pic ${i === 2 ? "sel" : ""}" style="height:52px;background:#3a3a3f">${[1, 2, 3].map((k) => `<img src="${catImg("morning")}" style="position:absolute;width:92px;top:2px;left:${i === 2 ? -26 + k * 7 : i === 3 ? 2 - k * 7 : -10}px;opacity:${i === 0 ? (k === 3 ? 1 : 0) : k / 3};${i === 4 ? `transform:scale(${0.6 + k * 0.13})` : ""}${i === 5 && k === 3 ? "clip-path:inset(0 45% 0 0)" : i === 5 ? "opacity:.12" : ""}">`).join("")}</div><div class="cap">${T(n)}</div></div>`).join("")}</div>`)}
      ${sec("", `${row("Time", slide(42, "0.6", " s"))}${row("Pace", ease(1))}${row("A click can skip it", toggle(true))}`)}
      ${sec("", `${b("Use for every entrance", { i: "globe", s: "width:100%" })}`)}${allSettings()}`,
    ov: (O) => O.sel(catRect("morning", 0.5), { dash: true }) + O.sel(catRect("morning", 0.46), { label: mars(), icon: "log-in" })
      + `<div class="pop" style="left:50%;bottom:16px;transform:translateX(-50%);padding:8px 14px;display:flex;align-items:center;gap:12px;width:430px">${ic("pause", 16)}<span class="sl"><i style="width:55%"></i><b style="left:55%"></b></span><span style="font-variant-numeric:tabular-nums">0.33 / 0.60 s</span>${ic("repeat", 15)}</div>` }) },
  { id: "09-camera", html: () => shell({ stage: G.m3({ sprites: [cat("proud")], text: undefined }), dock: storyDock(2), top: { tool: "Camera" },
    right: `${head("video", "Camera")}${scopeHere("From this moment until the next camera move")}${sec("Player will see", `<div style="display:flex;justify-content:center">${thumb(G.m3({ cam: { zoom: 1.75, x: 0.55, y: 0.42 } }), 254)}</div>`)}${sec("", `${row("Zoom", slide(50, "175", "%"))}${row("Move takes", slide(40, "0.6", " s"))}${row("Pace", ease(1))}${row("Wait until it stops", toggle(false))}`)}
      ${sec("", `<div style="display:flex;gap:8px">${b("Shake", { i: "vibrate", s: "flex:1" })}${b("Full view", { i: "maximize", s: "flex:1" })}</div>`)}${allSettings()}`,
    ov: (O) => { const r = { x: 302, y: 130, w: 731, h: 411 }; return `<div style="position:absolute;inset:0;overflow:hidden"><div style="position:absolute;${O.box(r)};box-shadow:0 0 0 2000px #000a"></div></div>` + O.sel(r, { label: T("Camera ends here"), icon: "video", handles: "nw ne sw se" }) + O.cur(1028, 536); } }) },
  { id: "10-hotspots", html: () => shell({ stage: G.m3({ text: undefined, sprites: [cat("proud", 0.36)] }), dock: storyDock(2), top: { tool: "Hotspots" },
    right: `${head("scan", "Door")}${scopeHere("A place the player can click")}${sec("When clicked", `${seg(["Say something", "Go to scene"], 1)}<div class="f" style="width:100%;height:44px;margin-top:9px">${thumb(G.hall(), 54)}<span style="flex:1">${T("Behind the Door")}</span>${ic("chevron-down", 13)}</div>`)}
      ${sec("Hint under the pointer", `<div class="f" style="width:100%">${T("Look behind the door")}</div>`)}${sec("", `${row("Show it only if", pick("Always", 118))}${row("Disappears after a click", toggle(false))}`)}
      ${sec("In this moment", [["Door", 1], ["Sunny spot", 0], ["Mars", 0]].map(([n, on]) => `<div class="menu" style="padding:0"><div class="mi ${on ? "on" : ""}">${ic("scan", 14)}${T(n)}</div></div>`).join(""))}${allSettings("All hotspot settings…")}`,
    ov: (O) => O.sel({ x: 560, y: 20, w: 560, h: 290 }, { label: T("Door"), icon: "scan", handles: "nw ne sw se n s e w", below: true })
      + O.sel(catRect("proud", 0.36), { dash: true })
      + `<svg style="position:absolute;inset:0;width:100%;height:100%" viewBox="0 0 1280 720"><polygon points="240,520 360,395 660,372 960,410 640,445 430,500" fill="#5bb6ff22" stroke="#5bb6ff" stroke-width="2" stroke-dasharray="7 5"/></svg>`
      + `<div class="pop bar" style="left:50%;bottom:14px;transform:translateX(-50%)">${b("Rectangle", { i: "square", c: "on" })}${b("Free shape", { i: "wand-sparkles" })}${b("Around Mars", { i: "user-round" })}<span class="d"></span>${b("Show as player sees", { i: "eye" })}</div>` }) },
  { id: "11-play-mode", html: () => { const W = 1440, H = 900, sw = 1440, sh = 810; return `<div class="app" style="width:${W}px;height:${H}px"><div class="stage" style="left:0;top:0;width:${sw}px;height:${sh}px"><div class="clip">${game(G.hall(), sw / 1280)}</div></div>
      <div style="position:absolute;left:0;right:0;bottom:0;height:90px;background:var(--chrome);display:flex;align-items:center;gap:10px;padding:0 20px">${b("Stop", { i: "x", c: "lg main" })}${b("Start over", { i: "rotate-ccw", c: "lg" })}<span style="margin-left:14px"><b style="font-weight:600">${T("Behind the Door")}</b><br><span class="mute">${T("Moment 1 of 3")}</span></span><span style="flex:1"></span>
      <span class="mute">${T("The game remembers")}</span><span class="chip" style="height:28px;font-size:12.5px;color:var(--ink);padding:0 10px">${T("went to the door: yes")}</span>${b("Edit this moment", { i: "mouse-pointer-2", c: "lg" })}</div></div>`; } },
];
