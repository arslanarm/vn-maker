import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "@playwright/test";

// Windows up to 900 px wide: one column that scrolls as a whole (#b62xj78i).

const TEXT = {
  en: { open: "Open demo project", characters: "Characters", sections: ["Scenes", "Map", "Screens", "Library", "Project", "Problems"] },
  ru: { open: "Открыть демо-проект", characters: "Персонажи", sections: ["Сцены", "Карта", "Экраны", "Библиотека", "Проект", "Проблемы"] },
} as const;
type Locale = keyof typeof TEXT;
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const LOCALES = ["en", "ru"] as const;
const SIZES = [{ width: 900, height: 800 }, { width: 683, height: 768 }];

async function openDemo(page: Page, locale: Locale, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
}

/** A click with the mouse where the section's button is, without scrolling to it. */
async function pressSection(page: Page, name: string) {
  const button = page.locator(".rail").getByRole("button", { name, exact: true });
  const box = (await button.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  await expect(button).toHaveClass(/active/);
}

const scrolled = (page: Page) => page.evaluate(() => document.querySelector(".v2-shell > .body")!.scrollTop);
const scrollTo = (page: Page, top: number) =>
  page.evaluate((top) => { document.querySelector(".v2-shell > .body")!.scrollTop = top; }, top);

/** The part of the window where the page shows, between the bars. */
const pageSpan = (page: Page) =>
  page.evaluate(() => ({
    top: document.querySelector(".v2-shell .rail")!.getBoundingClientRect().bottom,
    bottom: document.querySelector(".v2-shell > .status")!.getBoundingClientRect().top,
  }));

/** Turn the wheel over the middle of what is seen of `selector`. */
async function wheelOver(page: Page, selector: string, by: number) {
  const span = await pageSpan(page);
  const box = (await page.locator(selector).first().boundingBox())!;
  const top = Math.max(box.y, span.top);
  const bottom = Math.min(box.y + box.height, span.bottom);
  expect(bottom - top, `${selector} is on screen`).toBeGreaterThan(8);
  await page.mouse.move(box.x + box.width / 2, (top + bottom) / 2);
  await page.mouse.wheel(0, by);
}

async function expectWhole(page: Page, selector: string) {
  await expect.poll(async () => {
    const span = await pageSpan(page);
    const box = (await page.locator(selector).first().boundingBox())!;
    return box.y >= span.top - 0.5 && box.y + box.height <= span.bottom + 0.5;
  }, { message: `${selector} is seen whole` }).toBe(true);
}

/** A scene with an insert to drag and a choice with tags, a card for each. */
async function sceneToEdit(page: Page) {
  await page.evaluate(() => {
    const { sceneId, mutateProject } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    mutateProject((project: any) => {
      const scene = project.scenes[sceneId];
      return { ...project, scenes: { ...project.scenes, [sceneId]: { ...scene, steps: [
        ...scene.steps.filter((item: any) => item.type === "background").slice(0, 1),
        { type: "insert_show", id: "note", insert: "note", asset: "assets/images/theme_panel.png", position: { x: 0.2, y: 0.35 }, width: 0.2, style: "default", z: 0 },
        { type: "line", id: "one", speaker: null, text: "One" },
        { type: "choice", id: "pick", options: ["First", "Second"].map((label) => ({ label, then: "continue" })) },
      ] } } };
    });
  });
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-pictures", "ready");
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
}
const sceneSteps = (page: Page) => page.evaluate(() => {
  const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  return state.snapshot.project.scenes[state.sceneId].steps as any[];
});

for (const locale of LOCALES) {
  for (const size of SIZES) {
    const at = `at ${size.width}×${size.height} (${locale})`;

    test(`every section is one click away from every other ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      const names = TEXT[locale].sections;
      for (const from of names) {
        await pressSection(page, from);
        const row = await page.locator(".rail button").evaluateAll((buttons) =>
          buttons.map((button) => {
            const box = button.getBoundingClientRect();
            const top = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2);
            return box.width >= 40 && box.left >= 0 && box.right <= innerWidth && button.contains(top);
          }));
        expect(row, from).toEqual(names.map(() => true));
      }
    });

    test(`the wheel reaches everything and nothing is cut off ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      const [scenes, map, screens, library, project, problems] = TEXT[locale].sections;
      for (const name of [scenes, screens, project, problems]) {
        await pressSection(page, name);
        await expect.poll(() => scrolled(page)).toBe(0);
        // The stage first: whole, as wide as the window lets it, in its shape.
        await expectWhole(page, ".v2-stage");
        const stage = (await page.getByTestId("v2-stage").boundingBox())!;
        expect(stage.width).toBeGreaterThan(size.width - 20);
        expect(stage.width / stage.height).toBeCloseTo(16 / 9, 1);
        for (const part of [".v2-stage", ".v2-strip"]) {
          await scrollTo(page, 0);
          await wheelOver(page, part, 30);
          await expect.poll(() => scrolled(page), { message: `${name}: ${part}` }).toBeGreaterThan(0);
        }
        await scrollTo(page, 0);
        // Pictures come as they are seen and make the page longer.
        await expect.poll(async () => {
          await wheelOver(page, ".v2-panel", 5000);
          const panel = (await page.getByTestId("v2-panel").boundingBox())!;
          return panel.y + panel.height - (await pageSpan(page)).bottom;
        }, { message: `${name}: the panel's end` }).toBeLessThanOrEqual(1);
        await wheelOver(page, ".v2-panel", -5000);
        await expect.poll(() => scrolled(page)).toBe(0);
        // The page is no wider than the window.
        expect(await page.evaluate(() => { const body = document.querySelector(".v2-shell > .body")!; return body.scrollWidth - body.clientWidth; })).toBe(0);
      }

      // The Map fills the window and keeps the wheel; its card is whole.
      await pressSection(page, map);
      await expect(page.getByTestId("map-scene-card")).toBeVisible();
      await expectWhole(page, ".v2-full-surface");
      await expectWhole(page, '[data-testid="map-scene-card"]');
      await wheelOver(page, ".v2-full-surface", 300);
      expect(await scrolled(page)).toBe(0);

      // The Library: at least one card in a row beside the chosen one's.
      await pressSection(page, library);
      await expectWhole(page, '[data-testid="library-detail"]');
      const card = (await page.locator(".library-card").first().boundingBox())!;
      expect(card.width).toBeGreaterThan(100);
    });

    test(`the chosen one's card stays beside a long list in the Library ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      await page.evaluate(() => {
        (window as unknown as Win).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => {
          const characters = { ...project.characters };
          for (let at = 0; at < 30; at += 1) characters[`guest${at}`] = { ...characters.anna, id: `guest${at}`, display_name: `Guest ${at}` };
          return { ...project, characters };
        });
      });
      await pressSection(page, TEXT[locale].sections[3]);
      await wheelOver(page, ".library-main", 5000);
      await expect.poll(() => scrolled(page)).toBeGreaterThan(200);
      await expectWhole(page, '[data-testid="library-detail"]');
      const last = page.locator(".library-card").last();
      await expect(last).toBeInViewport();
      const name = (await last.locator("strong").textContent())!;
      const before = await scrolled(page);
      await last.click();
      await expect(page.getByTestId("library-detail").locator("input").first()).toHaveValue(name);
      expect(await scrolled(page)).toBe(before);
    });

    test(`a card and Tab bring into view what they lead to ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      for (const moment of ["moment-2", "moment-0"]) {
        await page.getByTestId(moment).click();
        await expect(page.getByTestId(moment)).toHaveClass(/active/);
        await expectWhole(page, `[data-testid="${moment}"]`);
        await expectWhole(page, ".v2-stage");
      }
      // From the first card through the panel to its end.
      await page.getByTestId("moment-0").focus();
      let inPanel = 0;
      for (let press = 0; press < 60; press += 1) {
        await page.keyboard.press("Tab");
        const at = await page.evaluate(() => {
          const node = document.activeElement as HTMLElement;
          const box = node.getBoundingClientRect();
          const page = document.querySelector(".v2-shell > .body")!;
          return {
            name: node.outerHTML.slice(0, 120), inPage: page.contains(node) && !node.closest(".rail"), panel: Boolean(node.closest(".v2-panel")),
            top: box.top, bottom: box.bottom,
          };
        });
        if (!at.inPage) { if (inPanel) break; else continue; }
        if (at.panel) inPanel += 1;
        const span = await pageSpan(page);
        expect(at.top, at.name).toBeGreaterThanOrEqual(span.top - 0.5);
        expect(at.bottom, at.name).toBeLessThanOrEqual(span.bottom + 0.5);
      }
      expect(inPanel).toBeGreaterThan(5);
      expect(await scrolled(page)).toBeGreaterThan(0);
    });

    test(`menus and windows on a scrolled page ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      await sceneToEdit(page);
      // Opened at a point of the window: gone with the scroll, the focus back.
      const add = page.getByTestId("moment-add-1");
      await scrollTo(page, 40);
      await add.click();
      const menu = page.getByTestId("moment-add-menu");
      await expect(menu).toBeInViewport({ ratio: 1 });
      await page.waitForTimeout(100);
      await expect(menu).toBeVisible();
      const from = await scrolled(page);
      await scrollTo(page, from + 30);
      await expect(menu).toHaveCount(0);
      await expect(add).toBeFocused();
      expect(await scrolled(page)).toBe(from + 30);

      // A tag's menu moves with the stage, and opens out from under the bar.
      await page.getByTestId("moment-1").click();
      const tag = page.getByTestId("stage-destination-0").locator(".stage-destination-button");
      await expect(tag).toBeVisible({ timeout: 15_000 });
      await tag.scrollIntoViewIfNeeded();
      const span = await pageSpan(page);
      const at = (await tag.boundingBox())!;
      await scrollTo(page, (await scrolled(page)) + at.y - span.top - 2);
      const place = (await tag.boundingBox())!;
      await page.mouse.click(place.x + place.width / 2, place.y + place.height / 2);
      const list = page.getByTestId("stage-destination-menu");
      await expect(list).toBeVisible();
      // No room over the tag, by the bar: down from it, and the page stays.
      const drop = await page.evaluate(() => {
        const list = document.querySelector('[data-testid="stage-destination-menu"]')!;
        return list.getBoundingClientRect().top - list.parentElement!.getBoundingClientRect().bottom;
      });
      expect(drop).toBeGreaterThanOrEqual(0);
      expect((await tag.boundingBox())!.y).toBeCloseTo(place.y, 0);
      await expectWhole(page, '[data-testid="stage-destination-menu"]');
      const gap = () => page.evaluate(() => {
        const list = document.querySelector('[data-testid="stage-destination-menu"]')!;
        return list.getBoundingClientRect().top - list.parentElement!.getBoundingClientRect().top;
      });
      const near = await gap();
      const opened = await scrolled(page);
      await page.mouse.wheel(0, 40);
      await expect.poll(() => scrolled(page)).toBe(opened + 40);
      await expect(list).toBeVisible();
      expect(await gap()).toBeCloseTo(near, 0);
      await page.keyboard.press("Escape");

      // The tag by the status line: up from it, though the stage goes on below.
      const low = (await tag.boundingBox())!;
      const stageEnd = async () => { const box = (await page.getByTestId("story-stage").boundingBox())!; return box.y + box.height; };
      await page.setViewportSize({ width: size.width, height: Math.round(low.y + low.height + 60) });
      await scrollTo(page, 0);
      const last = (await tag.boundingBox())!;
      await page.setViewportSize({ width: size.width, height: Math.round(last.y + last.height + 40) });
      expect(await stageEnd()).toBeGreaterThan((await pageSpan(page)).bottom);
      await page.mouse.click(last.x + last.width / 2, last.y + last.height / 2);
      await expect(list).toBeVisible();
      await expectWhole(page, '[data-testid="stage-destination-menu"]');
      expect((await list.boundingBox())!.y).toBeLessThan(last.y);
      await page.keyboard.press("Escape");
      await page.setViewportSize(size);

      // A window lies in the middle of the screen, and the page under it rests.
      await scrollTo(page, 200);
      const rest = await scrolled(page);
      await page.locator(".topbar button").last().click();
      const exportWindow = page.locator(".v2-export-window");
      await expect(exportWindow).toBeVisible();
      const box = (await exportWindow.boundingBox())!;
      expect(Math.abs(box.x + box.width / 2 - size.width / 2)).toBeLessThan(2);
      expect(Math.abs(box.y + box.height / 2 - size.height / 2)).toBeLessThan(2);
      const under = await scrolled(page);
      await page.mouse.move(size.width / 2, size.height / 2);
      await page.mouse.wheel(0, 300);
      await page.waitForTimeout(150);
      expect(await scrolled(page)).toBe(under);
      await page.keyboard.press("Escape");
      await expect(exportWindow).toBeHidden();
      await expect.poll(() => scrolled(page)).toBe(rest);
    });

    test(`a drag on the stage follows the pointer as the page scrolls ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      await sceneToEdit(page);
      const item = page.locator('[data-stage-item*="insert"]').first();
      // The mock measures an insert as it first draws it, maybe before its
      // picture has come; back on the moment it has the height.
      await page.getByTestId("moment-1").click();
      await expect(page.getByTestId("stage-destination-0")).toBeVisible({ timeout: 15_000 });
      await page.getByTestId("moment-0").click();
      await expect(page.getByTestId("stage-destination-0")).toHaveCount(0);
      await expect.poll(async () => (await item.boundingBox())!.height).toBeGreaterThan(50);
      const stage = (await page.getByTestId("story-stage").boundingBox())!;
      const start = (await item.boundingBox())!;
      const before = (await sceneSteps(page)).find((step) => step.type === "insert_show").position;
      const x = start.x + start.width / 2;
      const y = start.y + start.height / 2;
      const top = await scrolled(page);
      await page.keyboard.down("Alt");
      await page.mouse.move(x, y);
      await page.mouse.down();
      await page.mouse.move(x + 20, y - 20);
      await page.mouse.move(x + 40, y - 40);
      // The pointer rests; the page moves on under it.
      await page.evaluate(() => { document.querySelector(".v2-shell > .body")!.scrollTop += 60; });
      await expect.poll(() => scrolled(page)).toBe(top + 60);
      const off = async () => {
        const now = (await page.getByTestId("stage-selected").boundingBox())!;
        return Math.abs(now.y + now.height / 2 - (y - 40));
      };
      await expect.poll(off, { message: "the insert is still under the pointer" }).toBeLessThanOrEqual(1.5);
      await page.mouse.up();
      await page.keyboard.up("Alt");
      const moved = async () => (await sceneSteps(page)).find((step) => step.type === "insert_show").position;
      await expect.poll(async () => (await moved()).y).not.toBe(before.y);
      expect((await moved()).x).toBeCloseTo(before.x + 40 / stage.width, 2);
      expect((await moved()).y).toBeCloseTo(before.y + (60 - 40) / stage.height, 2);
    });
  }
}

for (const locale of LOCALES) {
  for (const size of SIZES) {
    test(`a tile from the shelf scrolls the page to the stage and stands where it was let go at ${size.width}×${size.height} (${locale})`, async ({ page }) => {
      await openDemo(page, locale, size);
      await sceneToEdit(page);
      // The stage is out of view, all but its lower edge.
      await page.locator(".stage-panel").getByRole("radio", { name: TEXT[locale].characters }).click();
      await scrollTo(page, 5000);
      const top = await scrolled(page);
      const span = await pageSpan(page);
      const tile = (await page.locator('[data-shelf-item^="character:"]').first().boundingBox())!;
      expect(tile.y).toBeGreaterThan(span.top);
      await page.mouse.move(tile.x + tile.width / 2, tile.y + tile.height / 2);
      await page.mouse.down();
      await page.mouse.move(tile.x + tile.width / 2 + 10, tile.y + tile.height / 2 + 10);
      const x = size.width * 0.7;
      // Held at the top edge, at rest: the page goes on to its beginning.
      await page.mouse.move(x, span.top + 60, { steps: 4 });
      await page.mouse.move(x, span.top + 10);
      await expect.poll(() => scrolled(page), { timeout: 10_000 }).toBe(0);
      expect(top).toBeGreaterThan(100);
      // Over the bar the stage is not under the pointer: nothing to let go on.
      await page.mouse.move(x, span.top - 20);
      await expect(page.getByTestId("stage-drop-character")).toHaveCount(0);
      const stage = (await page.getByTestId("story-stage").boundingBox())!;
      await page.mouse.move(x, stage.y + stage.height / 2);
      const shown = page.getByTestId("stage-drop-character");
      await expect(shown).toBeVisible();
      await page.mouse.up();
      const stands = async () => (await sceneSteps(page)).find((step) => step.type === "show")?.position;
      await expect.poll(stands).toBeTruthy();
      expect((await stands()).x).toBeCloseTo((x - stage.x) / stage.width, 2);
    });
  }
}

test("a button let go outside the window ends the drag: the page scrolls without moving it", async ({ page }) => {
  await openDemo(page, "en", SIZES[1]);
  // The page hears the press but never the release.
  const at = (await page.locator(".v2-strip").boundingBox())!;
  const x = at.x + at.width - 5;
  const y = at.y + 3;
  await page.mouse.move(x, y);
  await page.evaluate(([clientX, clientY]) => {
    const seen = window as unknown as { __told: number };
    seen.__told = 0;
    window.addEventListener("pointermove", (event) => { if (!event.isTrusted) seen.__told += 1; });
    document.querySelector(".v2-strip")!.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, pointerId: 1, pointerType: "mouse", isPrimary: true, clientX, clientY, button: 0, buttons: 1 }));
  }, [x, y]);
  const told = () => page.evaluate(() => (window as unknown as { __told: number }).__told);
  /** Scroll and wait until the page has told of it. */
  const scrollBy = (by: number) => page.evaluate((by) => new Promise<void>((done) => {
    const body = document.querySelector(".v2-shell > .body")!;
    body.addEventListener("scroll", () => requestAnimationFrame(() => done()), { once: true });
    body.scrollTop += by;
  }), by);
  await scrollBy(20);
  expect(await told()).toBe(1);
  // Back in the window with no button held.
  await page.mouse.move(x - 10, y);
  await scrollBy(20);
  expect(await told()).toBe(1);
});

for (const size of SIZES) {
  test(`a file from the computer goes where it is let go on a scrolled page at ${size.width}×${size.height}`, async ({ page }) => {
    await openDemo(page, "en", size);
    await sceneToEdit(page);
    await scrollTo(page, 120);
    await expect.poll(() => scrolled(page)).toBe(120);
    const picture = fileURLToPath(new URL("../../../examples/demo/assets/images/mira_neutral.png", import.meta.url));
    const files = await page.evaluateHandle((bytes) => {
      const data = new DataTransfer();
      data.items.add(new File([new Uint8Array(bytes)], "kai_wave.png", { type: "image/png" }));
      return data;
    }, [...readFileSync(picture)]);
    const target = page.getByTestId("story-stage");
    const stage = (await target.boundingBox())!;
    const at = { clientX: stage.x + stage.width * 0.7, clientY: stage.y + stage.height * 0.6 };
    await target.dispatchEvent("dragover", { dataTransfer: files, ...at });
    await expect(page.getByTestId("stage-drop")).toBeVisible();
    await target.dispatchEvent("drop", { dataTransfer: files, ...at });
    const stands = async () => (await sceneSteps(page)).find((step) => step.type === "show")?.position;
    await expect.poll(stands).toBeTruthy();
    expect((await stands()).x).toBeCloseTo(0.7, 2);
  });
}

test("the tutorial stays at hand, and what it shows on the stage comes into view", async ({ page }) => {
  await page.setViewportSize({ width: 683, height: 768 });
  await page.goto("/");
  await page.getByTestId("welcome-start-tutorial").click();
  const show = page.getByTestId("tutorial-show-change_line");
  await expect(show).toBeInViewport({ ratio: 1 });
  expect(await scrolled(page)).toBe(0);
  await scrollTo(page, 5000);
  await expect(show).toBeInViewport({ ratio: 1 });
  await show.click();
  await expect(page.locator(".stage-text-field")).toBeFocused({ timeout: 15_000 });
  await expectWhole(page, ".v2-stage");
  await page.keyboard.press("Escape");

  // One row of it, with the count and what to do now; the list on request.
  const panel = page.getByTestId("tutorial-panel");
  expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(48);
  await expect(page.getByTestId("tutorial-progress")).toHaveText("0 of 8");
  await page.getByTestId("tutorial-fold").click();
  await expect(panel.locator(".tutorial-steps li")).toHaveCount(8);
  await expect(page.getByTestId("tutorial-fold")).toHaveAttribute("aria-expanded", "true");
  expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(768 * 0.4 + 1);

  // A dialog covers the row of sections, and the page under it rests.
  await scrollTo(page, 300);
  await page.getByTestId("tutorial-reset").click();
  const dialog = page.locator(".modal");
  await expect(dialog).toBeVisible();
  const rest = await scrolled(page);
  const covered = () => page.evaluate(() => {
    const box = document.querySelector(".rail button")!.getBoundingClientRect();
    return Boolean(document.elementFromPoint(box.left + 10, box.top + 10)?.closest(".modal, .asset-modal"));
  });
  expect(await covered()).toBe(true);
  await page.mouse.move(340, 200);
  await page.mouse.wheel(0, 200);
  await page.waitForTimeout(150);
  expect(await scrolled(page)).toBe(rest);
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  // Shown a task from the list, one goes to the stage: the list folds.
  await show.click();
  expect((await panel.boundingBox())!.height).toBeLessThanOrEqual(48);
  await page.keyboard.press("Escape");

  // So does one that is opened from inside the page.
  await pressSection(page, TEXT.en.sections[3]);
  const detail = page.getByTestId("library-detail");
  await detail.getByRole("button", { name: "Add expression" }).first().click();
  await detail.locator(".asset-picker-field button").first().click();
  await expect(page.locator(".asset-modal")).toBeVisible();
  expect(await covered()).toBe(true);
});

test("a window wider than 900 px keeps its three columns and does not scroll", async ({ page }) => {
  await openDemo(page, "en", { width: 901, height: 800 });
  for (const name of TEXT.en.sections) {
    await pressSection(page, name);
    const at = await page.evaluate(() => {
      const body = document.querySelector(".v2-shell > .body")!;
      const part = (selector: string) => body.querySelector(selector)?.getBoundingClientRect();
      const [rail, main, panel] = [part(".rail")!, part(".v2-center, .v2-full-surface")!, part(".v2-panel")];
      return {
        columns: rail.right <= main.left + 0.5 && (!panel || (main.right <= panel.left + 0.5 && panel.width === 260)),
        rail: rail.width,
        still: getComputedStyle(body).overflowY,
      };
    });
    expect(at, name).toEqual({ columns: true, rail: 48, still: "visible" });
  }
});
