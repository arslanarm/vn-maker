// #bsjj28mu: on every screen the web mock reports the player's element ids,
// in the player's order, and each rect lies on what the mock draws:
// - PLAYER below is vn-player's `visual_query` for the demo project at
//   1280×720 (`title_screen`, `splash_screen`, `help_screen`,
//   `extras_screen` per tab, `game_screen`, `menus_screen` for Pause and
//   Backlog over the game, `settings_screen`, `save_screen`);
// - every reported rect is the drawn node of that id ±1.5 px (a group: the
//   union of its drawn items), and each of its `item_rects` is one drawn
//   part ±1.5 px (the quick menu's buttons, as in #m6gdew4f); ids the player reports but does not draw
//   either (the hint line on Help) are marked `data-mock-undrawn`;
// - Help: rows start where `help_geometry` puts them, the tabs follow the
//   theme's «words only» style, the heading and Back are the theme's words;
// - the «Mock preview» note covers nothing the game draws, on every screen.
// Each runs in English and Russian (the editor's language: the game's words
// stay the theme's).
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
type Rect = { x: number; y: number; w: number; h: number };
type Reported = { id: string; child_of?: string; rect: Rect; item_rects?: Rect[] };
const T = {
  en: { open: "Open demo project", screens: "Screens" },
  ru: { open: "Открыть демо-проект", screens: "Экраны" },
} as const;

const QUICK = ["backlog", "skip", "auto", "save", "load", "quicksave", "quickload", "settings"].map((key) => `game.quick.button.${key}<game.quick.inline`);
const GAME = ["game.dialogue.box", "game.dialogue.name", "game.dialogue.text", "game.dialogue.continue", "game.quick.inline", ...QUICK];
const MENU = ["menus.background", "menus.chrome.backdrop", "menus.heading", "menus.hint"];
const SLOTS = [0, 1, 2, 3, 4, 5].flatMap((i) => [`save.slot.${i}<save.slots`, `save.thumbnail<save.slot.${i}`]);
const EXTRAS = ["menus.background", "menus.chrome.backdrop", "menus.heading", "extras.tabs", "extras.divider"];
const PLAYER: Record<string, string[]> = {
  title: ["title.background", "title.divider", "title.title", "title.subtitle", "title.buttons",
    ...["new_game", "continue", "load", "extras", "help", "credits", "settings", "quit"].map((key) => `title.button.${key}<title.buttons`)],
  splash: ["splash.background", "splash.text", "splash.text.studio<splash.text"],
  help: ["menus.background", "menus.chrome.backdrop", "menus.heading", "help.tabs", "help.rows", "help.back"],
  // Only the shown tab's items (#ibs4n4b7).
  extras: [...EXTRAS, "extras.jukebox", "extras.jukebox.track.crystal_cave<extras.jukebox",
    "extras.jukebox.track.completion_sound<extras.jukebox", "extras.back"],
  "extras/credits": [...EXTRAS, "extras.credits", "extras.credits.main<extras.credits", "extras.back"],
  "extras/achievements": [...EXTRAS, "extras.achievements",
    ...["rooftop_talk", "hallway_visit", "secret_note"].map((id) => `extras.achievement.${id}<extras.achievements`), "extras.back"],
  // Without the scene under it (`game.camera`, `game.background`,
  // `game.sprite.*`): the step preview draws the scene, not this card.
  game: GAME,
  // The game screen under the menu (#3fcvdj2a).
  pause: [...GAME, ...MENU.filter((id) => id !== "menus.hint"), "menus.buttons", ...[0, 1, 2, 3, 4, 5, 6, 7].map((id) => `menus.button.${id}<menus.buttons`)],
  backlog: [...GAME, ...MENU],
  settings: [...MENU, "options.tabs",
    "options.group.display", ...["display.fullscreen", "skip.unread", "skip.after_choices"].map((id) => `options.widget.${id}<options.group.display`),
    "options.group.display-access", "options.widget.accessibility.reduce_motion<options.group.display-access"],
  save: [...MENU, "save.slots", ...SLOTS, "save.pages"],
  load: [...MENU, "save.slots", ...SLOTS, "save.pages"],
};
// How a card shows another tab: the editor selects one of its items.
const OPEN_TAB: Record<string, { field: string; src: RegExp }> = {
  "extras/credits": { field: "credits[0].sections[0].heading", src: /tab=credits/ },
  "extras/achievements": { field: "achievements[0].title", src: /tab=achievements/ },
};
// Reported by the player but not drawn there either (none on these cards).
const UNDRAWN: Record<string, string[]> = {};

async function openScreens(page: Page, lang: Lang) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: T[lang].open }).click();
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

/** The mock's answer to the editor's `elements` query. */
const reported = (page: Page) =>
  page.evaluate(() => new Promise<Reported[]>((resolve) => {
    const frame = document.querySelector<HTMLIFrameElement>('iframe[title="player-preview"]')!.contentWindow!;
    const seq = 2_000_000_000 + Math.floor(Math.random() * 1_000_000);
    const listen = (event: MessageEvent) => {
      const data = event.data as { seq?: number; elements?: Reported[] } | null;
      if (data?.seq !== seq) return;
      window.removeEventListener("message", listen);
      resolve(data.elements ?? []);
    };
    window.addEventListener("message", listen);
    frame.postMessage({ type: "vn-preview-visual", op: "elements", seq }, "*");
  }));

/**
 * Drawn nodes of the mock, by `id<parent`, in stage px; a group
 * (`data-mock-union` / `data-mock-items`) is the union of its drawn items,
 * a title text the box of its letters.
 * `undrawn` marks ids the player does not draw.
 */
const drawnNodes = (page: Page) =>
  page.frameLocator('iframe[title="player-preview"]').locator("#still-stage").evaluate((stage) => {
    const s = stage.getBoundingClientRect();
    type R = { x: number; y: number; w: number; h: number };
    const out: Record<string, { rect: R; items: R[]; undrawn: boolean; visible: boolean }> = {};
    const box = (node: HTMLElement) => {
      // A title text is its letters, as the player measures text.
      if (node.dataset.mockText && node.tagName !== "IMG") {
        const range = document.createRange();
        range.selectNodeContents(node);
        return range.getBoundingClientRect();
      }
      if (!node.hasAttribute("data-mock-union") && !node.hasAttribute("data-mock-items")) return node.getBoundingClientRect();
      const items = Array.from(node.querySelectorAll<HTMLElement>("[data-mock-item]")).map((item) => item.getBoundingClientRect());
      const left = Math.min(...items.map((b) => b.left)), top = Math.min(...items.map((b) => b.top));
      const right = Math.max(...items.map((b) => b.right)), bottom = Math.max(...items.map((b) => b.bottom));
      return { left, top, width: right - left, height: bottom - top };
    };
    for (const node of Array.from(stage.querySelectorAll<HTMLElement>("[data-mock-el]"))) {
      const b = box(node);
      const style = getComputedStyle(node);
      for (const token of node.dataset.mockEl!.split(" ").filter(Boolean)) {
        const [id, parent] = token.split("<");
        out[`${id}<${parent ?? node.dataset.mockChildOf ?? ""}`] = {
          rect: { x: b.left - s.left, y: b.top - s.top, w: b.width, h: b.height },
          items: Array.from(node.querySelectorAll<HTMLElement>("[data-mock-item]")).map((item) => {
            const i = item.getBoundingClientRect();
            return { x: i.left - s.left, y: i.top - s.top, w: i.width, h: i.height };
          }),
          undrawn: node.hasAttribute("data-mock-undrawn"),
          visible: b.width > 0 && b.height > 0 && style.visibility !== "hidden" && style.display !== "none",
        };
      }
    }
    return { nodes: out, stage: { w: s.width, h: s.height } };
  });

const overlaps = (a: Rect, b: Rect) =>
  Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) > 0 && Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) > 0;

/** Boxes (in the frame's pixels) of what the game draws (letters, filled or framed boxes), less full-screen backgrounds. */
const gameInk = (page: Page) =>
  page.frameLocator('iframe[title="player-preview"]').locator("#still-stage").evaluate((stage) => {
    const s = stage.getBoundingClientRect();
    const boxes: Array<{ x: number; y: number; w: number; h: number; what: string }> = [];
    const add = (r: DOMRect, what: string) => {
      if (r.width < 1 || r.height < 1 || r.width * r.height > s.width * s.height * 0.5) return;
      boxes.push({ x: r.left, y: r.top, w: r.width, h: r.height, what });
    };
    for (const el of Array.from(stage.querySelectorAll<HTMLElement>("*"))) {
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || style.display === "none" || Number(style.opacity) === 0) continue;
      for (const node of Array.from(el.childNodes)) {
        if (node.nodeType !== Node.TEXT_NODE || !node.textContent!.trim()) continue;
        const range = document.createRange();
        range.selectNodeContents(node);
        for (const r of Array.from(range.getClientRects())) add(r, node.textContent!.trim().slice(0, 20));
      }
      const filled = !/rgba\(.*,\s*0\)$|transparent/.test(style.backgroundColor) || style.backgroundImage !== "none";
      const framed = parseFloat(style.borderTopWidth) > 0 && !/rgba\(.*,\s*0\)$|transparent/.test(style.borderTopColor);
      if (filled || framed || el.tagName === "IMG") add(el.getBoundingClientRect(), el.dataset.mockEl ?? el.tagName);
    }
    return boxes;
  });

async function iframeBox(page: Page) {
  return (await page.locator('iframe[title="player-preview"]').boundingBox())!;
}

for (const lang of ["en", "ru"] as Lang[]) {
  for (const card of Object.keys(PLAYER)) {
    test(`${lang}: ${card}: the player's ids, each framed on what the mock draws ±1.5 px`, async ({ page }) => {
      const screen = card.split("/")[0];
      await openScreens(page, lang);
      await page.getByTestId(`strip-card-${screen}`).click();
      const frameEl = page.locator('iframe[title="player-preview"]');
      await expect(frameEl).toHaveAttribute("data-preview-screen", screen);
      const tab = OPEN_TAB[card];
      if (tab) {
        await page.evaluate((field) => (window as unknown as Win).__VN_EDITOR_STORE__.getState().focusIssue({ kind: "screens_invalid", field, severity: "warning", message: "probe" }), tab.field);
        await expect(frameEl).toHaveAttribute("src", tab.src);
      }
      await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
      const want = PLAYER[card];
      await expect.poll(async () => (await reported(page)).map((e) => e.id + (e.child_of ? `<${e.child_of}` : ""))).toEqual(want);

      const elements = await reported(page);
      const { nodes, stage } = await drawnNodes(page);
      for (const element of elements) {
        const node = nodes[`${element.id}<${element.child_of ?? ""}`];
        expect(node, `${element.id} is drawn`).toBeTruthy();
        expect(node.undrawn, `${element.id} drawn as in the player`).toBe((UNDRAWN[card] ?? []).includes(element.id));
        if (node.undrawn) continue;
        expect(node.visible, `${element.id} visible`).toBe(true);
        const frame = { x: element.rect.x * stage.w, y: element.rect.y * stage.h, w: element.rect.w * stage.w, h: element.rect.h * stage.h };
        const off = Math.max(Math.abs(frame.x - node.rect.x), Math.abs(frame.y - node.rect.y),
          Math.abs(frame.x + frame.w - node.rect.x - node.rect.w), Math.abs(frame.y + frame.h - node.rect.y - node.rect.h));
        expect(off, `${element.id}: frame ${JSON.stringify(frame)} on drawn ${JSON.stringify(node.rect)}`).toBeLessThanOrEqual(1.5);
        // Its parts (quick menu buttons, help rows and tabs, credit entries):
        // one rect per drawn part, each on it ±1.5 px.
        if (!element.item_rects) continue;
        expect(element.item_rects.length, `${element.id}: one item rect per drawn part`).toBe(node.items.length);
        element.item_rects.forEach((item, i) => {
          const at = { x: item.x * stage.w, y: item.y * stage.h, w: item.w * stage.w, h: item.h * stage.h };
          const d = node.items[i];
          const gap = Math.max(Math.abs(at.x - d.x), Math.abs(at.y - d.y), Math.abs(at.x + at.w - d.x - d.w), Math.abs(at.y + at.h - d.y - d.h));
          expect(gap, `${element.id} item ${i}: ${JSON.stringify(at)} on drawn ${JSON.stringify(d)}`).toBeLessThanOrEqual(1.5);
        });
      }
    });
  }

  test(`${lang}: the «Mock preview» note covers nothing the game draws, on every screen`, async ({ page }) => {
    await openScreens(page, lang);
    for (const card of ["title", "settings", "save", "load", "extras", "help", "splash", "game", "pause", "backlog"]) {
      await page.getByTestId(`strip-card-${card}`).click();
      await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-screen", card);
      await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
      const note = page.locator(".theme-preview > .notice");
      await expect(note).toBeVisible();
      const n = (await note.boundingBox())!;
      const f = await iframeBox(page);
      const covered = (await gameInk(page)).filter((b) => overlaps({ x: n.x - f.x, y: n.y - f.y, w: n.width, h: n.height }, b));
      expect(covered.map((b) => `${card}: ${b.what}`)).toEqual([]);
      // It sits inside the frame and takes no clicks.
      expect(n.x).toBeGreaterThanOrEqual(f.x);
      expect(n.x + n.width).toBeLessThanOrEqual(f.x + f.width + 0.5);
      expect(await note.evaluate((el) => getComputedStyle(el).pointerEvents)).toBe("none");
    }
  });

  test(`${lang}: help is laid out as the player's help_geometry, in the theme's words and tab style`, async ({ page }) => {
    await openScreens(page, lang);
    await page.getByTestId("strip-card-help").click();
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
    const theme = await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme);
    const frame = page.frameLocator('iframe[title="player-preview"]');
    // The words are the theme's (the game's language), whatever the editor's.
    await expect(frame.locator('[data-mock-help="heading"]')).toHaveText(theme.strings.menu.help);
    await expect(frame.locator('[data-mock-help="back"]')).toHaveText(theme.strings.menu.back);
    expect(theme.strings.menu.help).toBe("Справка");

    // help_geometry at 1280×720: tabs at 6 % / 15 %, `size × 1.8` high
    // (24 → 43.2); rows from 14 under them (165.2), each
    // `max(size × 1.35 + gap, 24)` = 20 × 1.35 + 14 = 41 high; Back at
    // (76.8, 650) 180 × 46.
    const elements = await reported(page);
    const byId = (id: string) => elements.find((e) => e.id === id)!;
    const near = (actual: number, expected: number, what: string) => expect(Math.abs(actual - expected), `${what}: ${actual} vs ${expected}`).toBeLessThanOrEqual(1);
    const tabs = byId("help.tabs");
    near(tabs.rect.x * 1280, 76.8, "tabs x");
    near(tabs.rect.y * 720, 108, "tabs y");
    near(tabs.rect.h * 720, 43.2, "tabs h");
    const rows = byId("help.rows") as Reported & { item_rects: Rect[] };
    near(rows.rect.y * 720, 165.2, "rows y");
    rows.item_rects.forEach((row, i) => {
      near(row.y * 720, 165.2 + i * 41, `row ${i} y`);
      near(row.h * 720, 41, `row ${i} h`);
      near(row.x * 1280, 76.8, `row ${i} x`);
      near(row.w * 1280, 1126.4, `row ${i} w`);
    });
    const back = byId("help.back");
    near(back.rect.x * 1280, 76.8, "back x");
    near(back.rect.y * 720, 650, "back y");

    // «Words only» tabs: no box; the shown tab is underlined in the theme's colour.
    expect(theme.help.tabs.style.variant).toBe("text");
    const looks = await frame.locator("[data-mock-help-tab]").evaluateAll((tabs) => tabs.map((tab) => {
      const style = getComputedStyle(tab);
      return { background: style.backgroundColor, underline: style.boxShadow };
    }));
    for (const look of looks) expect(look.background).toMatch(/rgba\(0, 0, 0, 0\)|transparent/);
    expect(looks[0].underline).toContain("rgb(255, 207, 138)");
    expect(looks[1].underline).toBe("none");
  });

  test(`${lang}: a theme without its own heading size has the player's 34 (menu_heading_area)`, async ({ page }) => {
    // The editor sends the theme with vn-core's defaults filled in; the mock
    // opened on its own reads the demo's theme.json, which sets no
    // `menus.heading.size`, so it falls back to its own default.
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.goto(`/mock-player/index.html?still=1&audio=0&screen=pause`);
    const heading = page.locator('[data-mock-el="menus.heading"]');
    await expect(heading).toBeVisible();
    const demo = await page.evaluate(async () => (await (await fetch("/mock-demo/theme.json")).json()) as { menus?: { heading?: { size?: number } } });
    expect(demo.menus?.heading?.size).toBeUndefined();
    const { stage, box, size } = await heading.evaluate((node) => {
      const s = document.getElementById("still-stage")!.getBoundingClientRect();
      const b = node.getBoundingClientRect();
      return { stage: { x: s.x, y: s.y, w: s.width }, box: { y: b.y, h: b.height }, size: parseFloat(getComputedStyle(node).fontSize) };
    });
    const unit = stage.w / 1280;
    const near = (actual: number, expected: number, what: string) => expect(Math.abs(actual - expected), `${what}: ${actual} vs ${expected}`).toBeLessThanOrEqual(1.5);
    // menu_heading_area at 1280×720: y = 10 % (72), h = 34 × 1.35 = 45.9; letters 34.
    near((box.y - stage.y) / unit, 72, "heading y");
    near(box.h / unit, 45.9, "heading h");
    near(size / unit, 34, "heading size");
  });
}
