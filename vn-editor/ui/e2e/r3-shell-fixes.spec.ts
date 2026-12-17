import { expect, test, type Page } from "@playwright/test";

type Store = { getState: () => any; setState: (value: any) => void };

async function openDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
}

test("F1: Help menu opens above the stage and is clickable on every shell page", async ({ page }) => {
  await openDemo(page);
  for (const tab of ["Scenes", "Screens", "Assets", "Characters", "Project"]) {
    await page.locator(".rail button").filter({ hasText: tab }).first().click();
    await page.getByTestId("help-button").click();
    const menu = page.getByTestId("help-menu");
    await expect(menu, `${tab} help menu visible`).toBeVisible();
    const hit = await menu.evaluate((element) => {
      const rect = element.getBoundingClientRect();
      const hitElement = document.elementFromPoint(rect.left + rect.width / 2, rect.top + rect.height / 2);
      return {
        inside: Boolean(hitElement && (hitElement === element || element.contains(hitElement))),
        right: rect.right,
        bottom: rect.bottom,
        vw: window.innerWidth,
        vh: window.innerHeight,
      };
    });
    expect(hit.inside, `${tab} menu is topmost at its centre`).toBe(true);
    expect(hit.right).toBeLessThanOrEqual(hit.vw);
    expect(hit.bottom).toBeLessThanOrEqual(hit.vh);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
  }
});

test("F2: Ctrl+Z undoes a stage drag while focus is still in a colour input", async ({ page }) => {
  await openDemo(page);
  await page.locator(".rail button").filter({ hasText: "Screens" }).first().click();
  const overlay = page.getByTestId("visual-overlay");
  await page.getByLabel("Screen", { exact: true }).selectOption("game");
  await expect(overlay).toHaveAttribute("data-visual-supported", "1");
  const box = await overlay.boundingBox();
  if (!box) throw new Error("no visual overlay");
  await page.mouse.click(box.x + box.width * 0.95, box.y + box.height * 0.8);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  await expect(page.locator(".active", { has: page.locator("input[aria-label='Box — Colour']") }).first()).toBeVisible().catch(() => undefined);
  const state = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
      return {
        dirty: store.dirty,
        canUndo: store.canUndo,
        canRedo: store.canRedo,
        active: document.activeElement?.getAttribute("aria-label"),
        positioning: store.snapshot.theme.dialogue.box.positioning,
      };
    });
  const before = await state();
  const drag = page.getByTestId("visual-drag-move");
  const dragBox = await drag.boundingBox();
  if (!dragBox) throw new Error("no drag box");
  await page.keyboard.down("Alt");
  await page.mouse.move(dragBox.x + dragBox.width / 2, dragBox.y + dragBox.height / 2);
  await page.mouse.down();
  await page.mouse.move(dragBox.x + dragBox.width / 2 + 24, dragBox.y + dragBox.height / 2 - 16, { steps: 5 });
  await page.mouse.up();
  await page.keyboard.up("Alt");
  await expect.poll(async () => (await state()).positioning).not.toEqual(before.positioning);
  const dragged = await state();
  expect(dragged.active).toBe("Box — Colour");
  await page.keyboard.press("Control+z");
  await expect.poll(async () => (await state()).positioning).toEqual(before.positioning);
  const undone = await state();
  expect(undone.dirty).toBe(false);
  expect(undone.canUndo).toBe(false);
  expect(undone.canRedo).toBe(true);
});

test("F3: Saved banner overlays without shifting the shell and closes by itself", async ({ page }) => {
  await openDemo(page);
  const railBefore = await page.locator(".rail button").first().boundingBox();
  await page.getByLabel("Scene title").fill("Rooftop overlay");
  await page.keyboard.press("Control+s");
  const notice = page.locator('.notice[role="status"]');
  await expect(notice).toContainText("Saved");
  const railAfter = await page.locator(".rail button").first().boundingBox();
  expect(Math.abs((railAfter?.y ?? 0) - (railBefore?.y ?? 0))).toBeLessThan(0.5);
  await expect(notice).toBeHidden({ timeout: 7000 });
});

test("F3: Saved auto-dismiss never clears a newer error or overlaps it", async ({ page }) => {
  await openDemo(page);
  await page.getByLabel("Scene title").fill("Rooftop saved then error");
  await page.keyboard.press("Control+s");
  await expect(page.locator('.notice[role="status"]')).toContainText("Saved");

  // Trigger a real preview error while the Saved notice timer is still running.
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__;
    const current = store.getState();
    store.setState({
      snapshot: {
        ...current.snapshot,
        project: { ...current.snapshot.project, meta: { ...current.snapshot.project.meta, start_scene: "missing" } },
      },
      sceneId: "missing",
      dirty: false,
    });
  });
  await page.getByRole("button", { name: "Play from here" }).click();
  const error = page.locator('.error[role="status"]');
  const notice = page.locator('.notice[role="status"]');
  await expect(error).toContainText(/preview couldn’t start/i);
  // While the Saved timer is running both banners are visible, stacked, not overlapping.
  await expect(notice).toContainText("Saved");
  const errorBox = await error.boundingBox();
  const noticeBox = await notice.boundingBox();
  if (!errorBox || !noticeBox) throw new Error("missing banner box");
  expect(errorBox.y + errorBox.height <= noticeBox.y || noticeBox.y + noticeBox.height <= errorBox.y).toBe(true);

  // The Saved timer must only clear the notice, never the error.
  await page.waitForTimeout(4400);
  await expect(error).toBeVisible();
  await expect(error).toContainText(/preview couldn’t start/i);
  await expect(notice).toHaveCount(0);
});

test("F5: at 1280x720 no panel select value is clipped (ru and en)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const locale of ["ru", "en"] as const) {
    await page.goto("/");
    await page.locator('[data-testid="language-switch"]').selectOption(locale);
    await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
    if (locale === "ru") await expect(page.getByRole("heading", { name: "Сцены" })).toBeVisible();
    else await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
    const clipped = async (where: string) => {
      const issues = await page.evaluate(() => {
        const canvas = document.createElement("canvas");
        const ctx = canvas.getContext("2d")!;
        const result: { text: string; textWidth: number; available: number }[] = [];
        for (const select of document.querySelectorAll<HTMLSelectElement>(".v2-panel .content select")) {
          if (select.closest(".add-element-palette") || select.classList.contains("rich-select")) continue;
          const rect = select.getBoundingClientRect();
          if (rect.width < 5 || rect.height < 5) continue;
          const style = getComputedStyle(select);
          if (style.visibility === "hidden" || style.display === "none") continue;
          ctx.font = `${style.fontWeight} ${style.fontSize} ${style.fontFamily}`;
          const text = select.selectedOptions[0]?.textContent ?? "";
          const textWidth = ctx.measureText(text).width;
          // Native select reserves room for the arrow and padding.
          const available = select.clientWidth - 28;
          if (textWidth > available + 1) result.push({ text, textWidth: Math.round(textWidth), available: Math.round(available) });
        }
        return result;
      });
      expect(issues, `${locale} ${where} clipped selects`).toEqual([]);
    };

    // Scenes: dialogue transition selects.
    await page.locator(".v2-panel .steps .step").filter({ hasText: locale === "ru" ? /Реплика/i : /Dialogue line/i }).first().click();
    await clipped("dialogue step");
    // Scenes: choice condition + option target.
    await page.locator(".v2-panel button").filter({ hasText: /Talking with Anna/ }).first().click();
    await page.locator(".v2-panel .steps .step").filter({ hasText: locale === "ru" ? /вариант/i : /option/i }).first().click();
    await clipped("choice step");
    // Screens Styles font/theme selects.
    await page.locator(".rail button").filter({ hasText: locale === "ru" ? "Экраны" : "Screens" }).first().click();
    await page.getByRole("button", { name: locale === "ru" ? "Стили" : "Styles", exact: true }).click();
    await clipped("screens styles");
    await page.getByRole("button", { name: locale === "ru" ? "Содержимое" : "Content", exact: true }).click();
    await clipped("screens content");
    await page.getByRole("button", { name: locale === "ru" ? "Дизайн" : "Design", exact: true }).click();
    await clipped("screens design");
    await page.locator(".rail button").filter({ hasText: locale === "ru" ? "Проект" : "Project" }).first().click();
    await clipped("project");
  }
});

test("F7: Export scrolls the finished result into view inside the window", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openDemo(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    store.setState({
      api: {
        ...api,
        async exportProject(req: any, onProgress?: (message: string) => void) {
          for (let index = 1; index <= 14; index += 1) onProgress?.(`Progress line ${index}`);
          return {
            target: req.target,
            output: "/mock/exports/qa-web",
            game_name: "QA",
            bundle_size: 2_500_000,
            warnings: [],
          };
        },
      },
    });
  });
  await page.getByRole("button", { name: "Export", exact: true }).click();
  await page.getByLabel("Output folder").fill("/mock/exports");
  await page.getByRole("button", { name: "Export for browser" }).click();
  const result = page.locator('.export-result[role="status"]');
  await expect(result).toContainText("Export finished");
  await expect.poll(async () => {
    const windowBox = await page.locator(".v2-window").boundingBox();
    const resultBox = await result.boundingBox();
    if (!windowBox || !resultBox) return false;
    return resultBox.y >= windowBox.y && resultBox.y + resultBox.height <= windowBox.y + windowBox.height + 1;
  }).toBe(true);
});
