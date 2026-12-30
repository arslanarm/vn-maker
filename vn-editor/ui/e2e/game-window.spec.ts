// #rsgdsygx: "Game window" at the end of the cards in Screens shows the game
// in a 1280×720 or a 1920×1080 window. It is only a way of looking.
import { expect, test, type Page } from "@playwright/test";
import { editInPreview } from "./preview";

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const FRAME = 'iframe[title="player-preview"]';
const TEXT = {
  en: { open: "Open demo project", screens: "Screens", scenes: "Scenes", label: "Game window", hint: "How the game looks in a window this size. Not saved to the project" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", scenes: "Сцены", label: "Окно игры", hint: "Как игра выглядит в окне этого размера. В проект не записывается" },
} as const;

async function setScaling(page: Page, scaling: string) {
  await editInPreview(page, () => page.evaluate((value) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    store.updateTheme({ ...store.snapshot.theme, screen: { ...store.snapshot.theme?.screen, scaling: value } });
  }, scaling));
}

async function openScreens(page: Page, lang: "en" | "ru" = "en") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.getByRole("button", { name: TEXT[lang].screens, exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  const scaling = await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.screen?.scaling ?? "native");
  if (scaling !== "native") await setScaling(page, "native");
}

const inner = (page: Page, selector = FRAME) =>
  page.locator(selector).evaluate((node: HTMLIFrameElement) => [node.contentWindow!.innerWidth, node.contentWindow!.innerHeight]);
const box = async (page: Page, id: string) => (await page.getByTestId(id).boundingBox())!;
const size = (page: Page, name: string) => page.getByTestId("game-window").getByRole("radio", { name });

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: the switch changes the player's window and nothing in the project`, async ({ page }) => {
    await openScreens(page, lang);
    const group = page.getByTestId("game-window");
    await expect(group).toContainText(`${TEXT[lang].label}:`);
    await expect(group).toHaveAttribute("title", TEXT[lang].hint);
    await expect(size(page, "1280×720")).toHaveAttribute("aria-checked", "true");
    expect(await inner(page)).toEqual([1280, 720]);
    const state = () => page.evaluate(() => {
      const { snapshot, canUndo, dirty, historyRevision } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      return JSON.stringify({ project: snapshot.project, theme: snapshot.theme, screens: snapshot.screens, canUndo, dirty, historyRevision });
    });
    const status = page.getByTestId("save-status");
    const before = [await state(), await status.textContent(), await page.getByTestId("history-undo").isEnabled()];
    const src = await page.locator(FRAME).getAttribute("src");

    await size(page, "1920×1080").click();
    await expect.poll(() => inner(page)).toEqual([1920, 1080]);
    // As large on the page as before, in the same player.
    const frame = (await page.locator(FRAME).boundingBox())!, stage = await page.locator(FRAME).evaluate((node) => {
      const around = node.parentElement!.getBoundingClientRect();
      return { width: around.width, height: around.height };
    });
    expect(Math.abs(frame.width - stage.width)).toBeLessThan(2.1);
    expect(Math.abs(frame.height - stage.height)).toBeLessThan(2.1);
    expect(await page.locator(FRAME).getAttribute("src")).toBe(src);
    expect([await state(), await status.textContent(), await page.getByTestId("history-undo").isEnabled()]).toEqual(before);

    // Kept on other screens and after a visit to Scenes, which keep 1280×720.
    await page.getByTestId("strip-card-save").click();
    await expect(page.locator(FRAME)).toHaveAttribute("data-preview-screen", "save");
    expect(await inner(page)).toEqual([1920, 1080]);
    await page.getByRole("button", { name: TEXT[lang].scenes, exact: true }).click();
    await expect(group).toHaveCount(0);
    await expect.poll(() => inner(page, '[data-testid="preview-frame"]')).toEqual([1280, 720]);
    await page.getByRole("button", { name: TEXT[lang].screens, exact: true }).click();
    await expect(size(page, "1920×1080")).toHaveAttribute("aria-checked", "true");
    await expect.poll(() => inner(page)).toEqual([1920, 1080]);
    // The keyboard moves between the two.
    await size(page, "1920×1080").focus();
    await page.keyboard.press("ArrowLeft");
    await expect(size(page, "1280×720")).toBeFocused();
    await expect.poll(() => inner(page)).toEqual([1280, 720]);
  });
}

test("the cards scroll beside the switch, and only get wider without it", async ({ page }) => {
  await openScreens(page);
  await page.setViewportSize({ width: 1180, height: 760 });
  const cards = page.locator(".v2-strip-cards");
  const at = async () => (await cards.boundingBox())!;
  for (const screen of ["title", "game"]) {
    await page.getByTestId(`strip-card-${screen}`).click();
    const group = await box(page, "game-window"), strip = await box(page, "v2-strip"), row = await at();
    expect(group.x).toBeGreaterThanOrEqual(row.x + row.width);
    expect(group.x + group.width).toBeLessThanOrEqual(strip.x + strip.width);
    await cards.evaluate((node) => { node.scrollLeft = node.scrollWidth; });
    expect(await box(page, "game-window")).toEqual(group);
    // The last card can be seen whole.
    const last = (await cards.getByRole("button").last().boundingBox())!;
    expect(last.x + last.width).toBeLessThanOrEqual(row.x + row.width + 1);
  }
  const before = await at(), first = await box(page, "show-it-with");
  for (const scaling of ["stretch", "fit"]) {
    await setScaling(page, scaling);
    await expect(page.getByTestId("game-window")).toHaveCount(0);
    const after = await at();
    expect([after.x, after.y, after.height]).toEqual([before.x, before.y, before.height]);
    expect(after.width).toBeGreaterThan(before.width);
    expect((await box(page, "show-it-with")).y).toBe(first.y);
  }
});

test("the cards are drawn again for the chosen window", async ({ page }) => {
  await openScreens(page);
  await expect(page.locator('.v2-screen-card [data-still-card]').first()).toHaveAttribute("data-still", "1");
  await page.locator(FRAME).evaluate((node: HTMLIFrameElement) => {
    const player = node.contentWindow! as Window & { __asked?: string[] };
    player.__asked = [];
    player.addEventListener("message", (event) => {
      if (event.data?.type === "vn-preview-moment-still") player.__asked!.push(`${event.data.screen} ${player.innerWidth}`);
    });
  });
  const asked = () => page.locator(FRAME).evaluate((node: HTMLIFrameElement) => (node.contentWindow! as Window & { __asked?: string[] }).__asked!);
  for (const [name, width] of [["1920×1080", 1920], ["1280×720", 1280]] as const) {
    await size(page, name).click();
    for (const screen of ["title", "save"]) await expect.poll(asked).toContain(`${screen} ${width}`);
  }
});

test("clicks, frames and snapping fit both windows, and the same drag writes the same place", async ({ page }) => {
  await openScreens(page);
  const title = page.frameLocator(FRAME).locator('[data-mock-text="title.title"]');
  const outline = page.getByTestId("visual-outline-selected");
  const place = () => page.evaluate(() => JSON.stringify((window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme?.title?.title_positioning ?? null));
  // The frame lies on the letters.
  const off = async () => {
    const frame = await outline.boundingBox(), text = await title.boundingBox();
    // The player draws its letters anew with each look it is given.
    if (!frame || !text) return Infinity;
    return Math.max(Math.abs(frame.x - text.x), Math.abs(frame.x + frame.width - text.x - text.width));
  };
  const before = await place(), places: string[] = [];
  const text = (await title.boundingBox())!;
  await page.mouse.click(text.x + text.width / 2, text.y + text.height / 2);
  for (const [name, width] of [["1280×720", 1280], ["1920×1080", 1920], ["1280×720", 1280]] as const) {
    await size(page, name).click();
    await expect.poll(async () => (await inner(page))[0]).toBe(width);
    // Still selected; the frame follows the player's new window.
    await expect(outline).toHaveAttribute("data-visual-element-id", "title.title");
    await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-player", "ready");
    await expect.poll(off, name).toBeLessThan(3);
    const handle = (await page.getByTestId("visual-drag-move").boundingBox())!, stage = (await page.locator(FRAME).boundingBox())!;
    const from = { x: handle.x + handle.width / 2, y: handle.y + handle.height / 2 };
    const by = (x: number, y: number) => page.mouse.move(from.x + (x * stage.width) / 1280, from.y + (y * stage.height) / 720, { steps: 4 });
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await by(60, 40);
    await by(101.4, 61.4);
    await expect(page.getByTestId(/^visual-snap-guide-/).first(), name).toBeVisible();
    await page.mouse.up();
    await expect.poll(place, name).not.toBe(before);
    places.push(await place());
    await page.getByTestId("history-undo").click();
    await expect.poll(place, name).toBe(before);
  }
  expect(places[1]).toBe(places[0]);
  expect(places[2]).toBe(places[0]);
});

test("the mouse wheel reaches the last card beside the switch, and back", async ({ page }) => {
  await openScreens(page);
  await expect(page.getByTestId("game-window")).toBeVisible();
  const row = page.locator(".v2-strip-cards");
  const last = row.locator("button").last();
  await expect(last).not.toBeInViewport({ ratio: 0.99 });
  const at = (await row.boundingBox())!;
  await page.mouse.move(at.x + 150, at.y + 20);
  await page.mouse.wheel(0, 1200);
  await expect(last).toBeInViewport({ ratio: 0.99 });
  await page.mouse.wheel(0, -1200);
  await expect.poll(() => row.evaluate((element) => element.scrollLeft)).toBe(0);
});

test("a wheel that counts in lines or pages moves the cards as far as one in pixels (#vahqgpkx)", async ({ page }) => {
  await page.setViewportSize({ width: 1000, height: 800 });
  await openScreens(page);
  const row = page.locator(".v2-strip-cards");
  const moved = (deltaY: number, deltaMode: number) => row.evaluate((element, turn) => {
    element.scrollLeft = 0;
    element.dispatchEvent(new WheelEvent("wheel", { ...turn, bubbles: true, cancelable: true }));
    return element.scrollLeft;
  }, { deltaY, deltaMode });
  const room = await row.evaluate((element) => ({ most: element.scrollWidth - element.clientWidth, page: element.clientWidth }));
  expect(room.most).toBeGreaterThan(120);
  expect(await moved(120, 0)).toBe(120);
  expect(await moved(3, 1)).toBe(120);
  expect(await moved(1, 2)).toBeCloseTo(Math.min(room.page, room.most), 0);
});
