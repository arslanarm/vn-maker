// Stand-in for the real player: same reference size (1280x720) and the same default
// geometry (dialogue box, sprite rect, choices) so overlays sit where they would in the app.
import { T } from "./i18n.mjs";
const IMG = "/examples/last-sunbeam/assets/images/";
export const THEMES = {
  sun: { name: "Sunbeam", box: "#3a2618", op: 0.9, bd: "#8a6238", tx: "#f6e7cf", nm: "#ffcf8a", hov: "#5a3a20" },
  night: { name: "Classic Night", box: "#141a28", op: 0.92, bd: "#465a82", tx: "#e8eefc", nm: "#7896d2", hov: "#3c5a96" },
  paper: { name: "Paper", box: "#fffaf0", op: 0.94, bd: "#c8b89a", tx: "#2b241d", nm: "#b5653a", hov: "#e8d2b0" },
  contrast: { name: "High Contrast", box: "#000000", op: 1, bd: "#ffffff", tx: "#ffffff", nm: "#ffff00", hov: "#333300" },
  ink: { name: "Warm Ink", box: "#2a1420", op: 0.94, bd: "#8a5a6a", tx: "#fbe8d0", nm: "#e0a060", hov: "#6a3a2a" },
  mono: { name: "Mono", box: "#1c1c1c", op: 0.95, bd: "#707070", tx: "#f2f2f2", nm: "#c8c8c8", hov: "#3a3a3a" },
  arcade: { name: "Arcade Blue", box: "#10224a", op: 0.94, bd: "#35a0ff", tx: "#f0fbff", nm: "#35f0ff", hov: "#1d4a8a" },
};
const rgba = (hex, a) => hex + Math.round(a * 255).toString(16).padStart(2, "0");
export const BOX = { x: 24, y: 446, w: 1232, h: 250 };
// Visible cat inside the 700x600 sprite, in stage units, for a sprite centred at x (0..1).
export const FEET = 662 / 720;
export const catRect = (k, x = 0.5, y = FEET, s = 1) => {
  const [dx, dy, w, h] = k === "proud" ? [265, 117, 156, 226] : [218, 44, 236, 276];
  return { x: x * 1280 + (dx - 336) * s, y: y * 720 + (dy - 576) * s, w: w * s, h: h * s };
};
/** Feet point that keeps the visible art's bottom centre still while the size changes. */
export const catResized = (k, s, x = 0.5, y = FEET) => {
  const a = catRect(k, x, y), z = catRect(k, x, y, s);
  return { x: x + (a.x + a.w / 2 - z.x - z.w / 2) / 1280, y: y + (a.y + a.h - z.y - z.h) / 720, s };
};
const BGS = {
  morning: ["bg_morning.jpg", ""],
  golden: ["bg_golden.jpg", ""],
  // The door of the same CC0 photo, cropped and cooled: stands for a second room.
  hall: ["bg_morning.jpg", "transform:scale(1.9);transform-origin:78% 0;filter:saturate(.45) brightness(.6) hue-rotate(170deg)"],
  evening: ["bg_golden.jpg", "filter:brightness(.5) saturate(.8)"],
};
export const bgPic = (k) => `<img class="bg" src="${IMG}${BGS[k][0]}" style="${BGS[k][1]}">`;
export const catImg = (k) => `${IMG}mars_${k}.png`;
const QUICK = ["History", "Skip", "Auto", "Save", "Load", "Q.Save", "Q.Load", "Settings"];

function screenHtml(g, t) {
  const btn = (s, x, y, w, h = 54, hot) =>
    `<div class="ch" style="left:${x}px;top:${y}px;width:${w}px;height:${h}px;font-size:24px;background:${rgba(hot ? t.hov : t.box, t.op)};border-color:${hot ? t.nm : t.bd};color:${t.tx}">${s}</div>`;
  const head = (s) => `<div style="position:absolute;left:0;right:0;top:44px;text-align:center;font-size:44px;color:${t.nm}">${s}</div>`;
  const veil = `<div style="position:absolute;inset:0;background:${rgba(t.box, 0.82)}"></div>`;
  switch (g.screen) {
    case "title": {
      const p = g.tb ?? { x: 96, y: 330, w: 330 };
      const tt = g.tt ?? { x: 96, y: 108 };
      const names = g.buttons ?? ["New game", "Continue", "Load", "Settings", "Quit"];
      return `${bgPic(g.bg ?? "golden")}<div style="position:absolute;inset:0;background:linear-gradient(90deg,${rgba(t.box, 0.78)},transparent 62%)"></div>
        ${g.noCat ? "" : `<img class="sp" src="${catImg("morning")}" style="left:${0.72 * 1280 - 336}px;top:110px">`}
        <div style="position:absolute;left:${tt.x}px;top:${tt.y}px;font-size:76px;line-height:1.05;color:${t.nm};width:640px">${T("The Last Sunbeam")}</div>
        <div style="position:absolute;left:${tt.x}px;top:${tt.y + 94}px;font-size:26px;color:${t.tx};opacity:.85">${T("A small story about a big cat")}</div>
        ${names.map((n, i) => btn(T(n), p.x, p.y + i * 66, p.w, 54, g.hot === i)).join("")}${g.extra ?? ""}`;
    }
    case "pause":
      return `${bgPic("morning")}${veil}${head(T("Paused"))}${["Resume", "Save", "Load", "Settings", "Title"].map((n, i) => btn(T(n), 440, 180 + i * 76, 400)).join("")}`;
    case "settings":
      return `${bgPic("golden")}${veil}${head(T("Settings"))}${["Music", "Sound", "Text speed", "Auto speed"].map((n, i) => `<div style="position:absolute;left:260px;top:${176 + i * 84}px;font-size:28px;color:${t.tx}">${T(n)}</div><div style="position:absolute;left:600px;top:${192 + i * 84}px;width:400px;height:10px;background:${t.bd}"><div style="width:${[70, 85, 50, 40][i]}%;height:10px;background:${t.nm}"></div></div>`).join("")}${btn(T("Back"), 490, 600, 300)}`;
    case "save": case "load":
      return `${bgPic("golden")}${veil}${head(T(g.screen === "save" ? "Save" : "Load"))}${[0, 1, 2, 3, 4, 5].map((i) => { const x = 130 + (i % 3) * 350, y = 130 + (i >> 1 > 0 && i > 2 ? 1 : 0) * 236; return `<div style="position:absolute;left:${x}px;top:${y}px;width:320px;height:214px;border:2px solid ${t.bd};background:${rgba(t.box, 0.8)};overflow:hidden">${i < 2 ? `<div style="position:absolute;width:316px;height:178px;overflow:hidden"><img src="${IMG}${i ? "bg_golden.jpg" : "bg_morning.jpg"}" style="width:316px"></div>` : ""}<div style="position:absolute;left:10px;bottom:5px;font-size:20px;color:${t.tx}">${i < 2 ? `${T("Slot")} ${i + 1}` : T("Empty")}</div></div>`; }).join("")}${btn(T("Back"), 490, 626, 300)}`;
    case "help":
      return `${bgPic("golden")}${veil}${head(T("Help"))}${[["Space / Enter", "Next line"], ["Page Up", "Go back"], ["Tab", "Skip"], ["F5 / F9", "Quick save / load"]].map(([k, v], i) => `<div style="position:absolute;left:280px;top:${170 + i * 74}px;font-size:28px;color:${t.nm}">${T(k)}</div><div style="position:absolute;left:640px;top:${170 + i * 74}px;font-size:28px;color:${t.tx}">${T(v)}</div>`).join("")}${btn(T("Back"), 490, 600, 300)}`;
    case "extras":
      return `${bgPic("golden")}${veil}${head(T("Extras"))}${["Jukebox", "Achievements", "Credits"].map((n, i) => btn(T(n), 180 + i * 320, 150, 290, 50, i === 1)).join("")}${[0, 1, 2, 3].map((i) => `<div style="position:absolute;left:${190 + (i % 2) * 460}px;top:${250 + (i >> 1) * 140}px;width:430px;height:118px;border:2px solid ${t.bd};background:${rgba(t.box, 0.8)}"></div>`).join("")}${btn(T("Back"), 490, 600, 300)}`;
    case "splash":
      return `<div style="position:absolute;inset:0;background:#120c0a;display:grid;place-items:center;font-size:44px;color:${t.nm}">${T("Carpet Studio presents")}</div>`;
  }
}

export function game(g, s) {
  const t = { ...THEMES[g.theme ?? "sun"], ...(g.over ?? {}) };
  const wrap = (inner, extra = "") => `<div class="g" style="transform:scale(${s});${extra}">${inner}</div>`;
  if (g.screen) return wrap(screenHtml(g, t));
  if (!g.bg) return wrap("", "background:#222225");
  const cam = g.cam ? `position:absolute;inset:0;transform-origin:${g.cam.x * 100}% ${g.cam.y * 100}%;transform:scale(${g.cam.zoom})` : "position:absolute;inset:0";
  const fx = g.fx ? `;filter:${g.fx}` : "";
  const sprites = (g.sprites ?? []).map((p) => `<img class="sp" src="${catImg(p.k)}" style="left:${(p.x ?? 0.5) * 1280 - 336}px;top:${(p.y ?? FEET) * 720 - 576}px;transform:scale(${p.s ?? 1});transform-origin:50% 100%;opacity:${p.op ?? 1}">`).join("");
  const b = { ...BOX, ...(g.box ?? {}) };
  const q = g.quick ?? "box";
  const inner = Math.max(0, b.h - 78);
  const qStyle = q === "box"
    ? `left:${b.x}px;width:${b.w}px;top:${b.y + b.h - 38}px`
    : q === "top" ? "right:24px;top:20px" : `left:${q.x}px;top:${q.y}px`;
  const say = g.text === undefined ? "" : `
    <div class="box" style="left:${b.x}px;top:${b.y}px;width:${b.w}px;height:${b.h}px;background:${rgba(t.box, t.op)};border-color:${t.bd};border-radius:${t.r ?? 0}px"></div>
    <div style="position:absolute;left:${b.x + 30}px;top:${b.y + 20}px;width:${b.w - 60}px;height:${inner + 20}px;overflow:hidden">
      ${g.name ? `<div style="font-size:28px;line-height:34px;color:${t.nm};margin-bottom:6px">${g.name}</div>` : ""}
      <div style="font-size:${t.size ?? 30}px;line-height:1.32;color:${t.tx}">${g.text}</div></div>`;
  const quick = g.text === undefined || q === "none" ? "" : `<div class="qb" style="${qStyle}">${(g.quickItems ?? QUICK).map((n) => `<span style="background:${rgba(t.box, 1)};border-color:${t.bd};color:${t.tx}">${T(n)}</span>`).join("")}</div>`;
  const n = g.choices?.length ?? 0;
  const top = g.cy ?? 190;
  const choices = (g.choices ?? []).map((c, i) => `<div class="ch" style="left:260px;width:760px;height:58px;top:${top + i * 72}px;background:${rgba(g.hot === i ? t.hov : t.box, 0.95)};border-color:${g.hot === i ? t.nm : t.bd};color:${t.tx}"><span>${c}</span></div>`).join("");
  return wrap(`<div style="${cam}${fx}">${bgPic(g.bg)}${sprites}</div>${say}${quick}${n ? choices : ""}${g.extra ?? ""}`);
}
export const thumb = (g, w) => `<div class="pic" style="width:${w}px;height:${Math.round(w * 0.5625)}px">${game(g, w / 1280)}</div>`;
