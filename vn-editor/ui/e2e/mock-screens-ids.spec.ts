// #bsjj28mu: on every screen the web mock reports the player's element ids,
// in the player's order, and each rect lies on what the mock draws:
// - PLAYER below is vn-player's `visual_query` for the demo project at
//   1280×720 (`title_screen`, `splash_screen`, `help_screen`);
// - every reported rect overlaps the drawn node of that id; ids the player
//   reports but does not draw either (the hint line on Help) are marked
//   `data-mock-undrawn`;
// - Help: rows start where `help_geometry` puts them, the tabs follow the
//   theme's «words only» style, the heading and Back are the theme's words;
// - the «Mock preview» note covers nothing the game draws, on every screen.
// Each runs in English and Russian (the editor's language: the game's words
// stay the theme's).
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
type Rect = { x: number; y: number; w: number; h: number };
type Reported = { id: string; child_of?: string; rect: Rect };
const T = {
  en: { open: "Open demo project", screens: "Screens" },
  ru: { open: "Открыть демо-проект", screens: "Экраны" },
} as const;

// The other screens follow in #3fcvdj2a (game, pause, backlog) and
// #2qbxfquy (settings, save/load, extras).
const PLAYER: Record<string, string[]> = {
  title: ["title.background", "title.divider", "title.title", "title.subtitle", "title.buttons",
    ...["new_game", "continue", "load", "extras", "help", "credits", "settings", "quit"].map((key) => `title.button.${key}<title.buttons`)],
  splash: ["splash.background", "splash.text", "splash.text.studio<splash.text"],
  help: ["menus.background", "menus.chrome.backdrop", "menus.heading", "help.tabs", "help.rows", "help.back", "menus.hint"],
};
// Reported by the player but not drawn there either: the hint line on Help.
const UNDRAWN: Record<string, string[]> = { help: ["menus.hint"] };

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

/** Drawn nodes of the mock, by `id<parent`, in stage fractions; `undrawn` marks ids the player does not draw. */
const drawnNodes = (page: Page) =>
  page.frameLocator('iframe[title="player-preview"]').locator("#still-stage").evaluate((stage) => {
    const s = stage.getBoundingClientRect();
    const out: Record<string, { rect: { x: number; y: number; w: number; h: number }; undrawn: boolean; visible: boolean }> = {};
    for (const node of Array.from(stage.querySelectorAll<HTMLElement>("[data-mock-el]"))) {
      const b = node.getBoundingClientRect();
      const style = getComputedStyle(node);
      for (const token of node.dataset.mockEl!.split(" ").filter(Boolean)) {
        const [id, parent] = token.split("<");
        out[`${id}<${parent ?? node.dataset.mockChildOf ?? ""}`] = {
          rect: { x: (b.left - s.left) / s.width, y: (b.top - s.top) / s.height, w: b.width / s.width, h: b.height / s.height },
          undrawn: node.hasAttribute("data-mock-undrawn"),
          visible: b.width > 0 && b.height > 0 && style.visibility !== "hidden" && style.display !== "none",
        };
      }
    }
    return out;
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
    test(`${lang}: ${card}: the player's ids, each on what the mock draws`, async ({ page }) => {
      await openScreens(page, lang);
      await page.getByTestId(`strip-card-${card}`).click();
      await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-screen", card);
      await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
      const want = PLAYER[card];
      await expect.poll(async () => (await reported(page)).map((e) => e.id + (e.child_of ? `<${e.child_of}` : ""))).toEqual(want);

      const elements = await reported(page);
      const nodes = await drawnNodes(page);
      for (const element of elements) {
        const node = nodes[`${element.id}<${element.child_of ?? ""}`];
        expect(node, `${element.id} is drawn`).toBeTruthy();
        expect(node.undrawn, `${element.id} drawn as in the player`).toBe((UNDRAWN[card] ?? []).includes(element.id));
        if (node.undrawn) continue;
        expect(node.visible, `${element.id} visible`).toBe(true);
        expect(overlaps(element.rect, node.rect), `${element.id}: ${JSON.stringify(element.rect)} on ${JSON.stringify(node.rect)}`).toBe(true);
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
}
