import { expect, test } from "@playwright/test";

// QA first run v2 (#rsu2fsbn): the editor's language and the new project's folder.

test("D5: on a first start the editor speaks the system's language", async ({ page }) => {
  await page.addInitScript(() => {
    if (!sessionStorage.getItem("seeded")) {
      localStorage.clear();
      localStorage.setItem("vn-mock-os-locale", "ru_RU.UTF-8");
      sessionStorage.setItem("seeded", "1");
    }
  });
  await page.goto("/");
  await expect(page.getByTestId("welcome-start-tutorial")).toContainText("Начать обучение");
  await expect(page.getByTestId("language-switch")).toHaveValue("ru");
  // A language the author picks stays, whatever the system says.
  await page.getByTestId("language-switch").selectOption("en");
  await page.reload();
  await expect(page.getByTestId("language-switch")).toHaveValue("en");
  await expect(page.getByTestId("welcome-start-tutorial")).not.toContainText("Начать обучение");
});

test("D5: a language chosen before is kept on a ru system", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("vn-mock-os-locale", "ru_RU.UTF-8");
    localStorage.setItem("vn-editor-locale", "en");
  });
  await page.goto("/");
  await expect(page.getByTestId("language-switch")).toHaveValue("en");
});

for (const locale of ["en", "ru"] as const) {
  test(`M6: a new project goes to Documents/VN-Maker, not /tmp (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByTestId("welcome-new-empty").click();
    const parent = page.getByTestId("welcome-parent");
    await expect(parent).toHaveValue("/mock/Documents/VN-Maker");
    await page.getByTestId("welcome-title").fill(locale === "ru" ? "Моя новелла" : "My novel");
    await page.getByRole("button", { name: locale === "ru" ? "Создать" : "Create" }).click();
    await expect(page.getByTestId("welcome-start-tutorial")).toHaveCount(0);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`M3: a quick menu button shows its bar, which is selected and dragged out of the box with a note (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByTestId("welcome-start-tutorial").click();
    await page.getByTestId("tutorial-step-move_quick_bar").locator("button.tutorial-step").click();
    await page.getByTestId("tutorial-show-move_quick_bar").click();
    const overlay = page.getByTestId("visual-overlay");
    await expect(overlay).toHaveAttribute("data-visual-supported", "1");
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /screen=game/);
    // A drawn button of the bar.
    const player = page.frameLocator('iframe[title="player-preview"]');
    const button = (await player.locator('[data-mock-quick-button="backlog"]').boundingBox())!;
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    const selected = page.getByTestId("visual-outline-selected");
    await expect(selected).toHaveAttribute("data-visual-element-id", "game.quick.button.backlog");
    const frame = page.getByTestId("visual-parent-frame");
    await expect(frame).toHaveAttribute("data-visual-element-id", "game.quick.inline");
    const label = page.getByTestId("visual-parent-label");
    await expect(label).toContainText(locale === "ru" ? "Быстрое меню" : "Quick menu");
    // The bar's label never covers the selected button's own tag.
    const own = (await page.getByTestId("visual-outline-selected-label").boundingBox())!;
    const bar = (await label.boundingBox())!;
    const apart = own.x + own.width <= bar.x || bar.x + bar.width <= own.x
      || own.y + own.height <= bar.y || bar.y + bar.height <= own.y;
    expect(apart).toBe(true);
    // A button has nothing to drag by itself: what moves is what is selected.
    await expect(page.getByTestId("visual-drag-move")).toHaveCount(0);

    await label.click();
    await expect(selected).toHaveAttribute("data-visual-element-id", "game.quick.inline");
    await expect(frame).toHaveCount(0);
    // After each drag or put-back the preview reloads at an address with (or
    // without) the bar's offset `qb_off`; drag only once that one is ready.
    const settled = async (dragged: boolean) => {
      const still = page.locator('iframe[title="player-preview"]');
      if (dragged) await expect(still).toHaveAttribute("src", /qb_off=/);
      else await expect(still).not.toHaveAttribute("src", /qb_off=/);
      await expect(still).toHaveAttribute("data-preview-ready", "1");
      await expect(overlay).toHaveAttribute("data-visual-supported", "1");
      await expect(selected).toHaveAttribute("data-visual-element-id", "game.quick.inline");
    };
    const dragBar = async (dx: number, dy: number) => {
      const drag = (await page.getByTestId("visual-drag-move").boundingBox())!;
      await page.keyboard.down("Alt");
      await page.mouse.move(drag.x + drag.width / 2, drag.y + drag.height / 2);
      await page.mouse.down();
      await page.mouse.move(drag.x + drag.width / 2 + dx, drag.y + drag.height / 2 + dy, { steps: 4 });
      await page.mouse.up();
      await page.keyboard.up("Alt");
    };
    await dragBar(24, -60);
    const note = page.getByTestId("visual-quick-note");
    await expect(note).toContainText(locale === "ru" ? "Быстрое меню теперь стоит отдельно от окна диалога." : "The quick menu now stands apart from the dialogue box.");
    await expect(page.getByTestId("tutorial-step-move_quick_bar")).toHaveAttribute("data-done", "1");
    const quickBar = () => page.evaluate(() => {
      const quick = (window as unknown as { __VN_EDITOR_STORE__: { getState(): any } }).__VN_EDITOR_STORE__.getState().snapshot.theme?.quick_bar ?? {};
      return { positioning: quick.positioning ?? null, position: quick.position ?? null };
    });
    expect((await quickBar()).positioning).not.toBeNull();
    // The panel says where the bar is: where it was dragged, not in the box.
    const standsAt = page.getByRole("radiogroup", { name: locale === "ru" ? "Где стоит" : "Stands at" });
    await expect(standsAt.getByRole("radio", { checked: true })).toHaveText(locale === "ru" ? "Где перетащили" : "Where you dragged it");
    // One way back while the note is up.
    await expect(page.getByTestId("visual-reset-position")).toHaveCount(0);
    // The drag hint of the wide bar reads as lines, not a word per line. The
    // preview reloads after the drag and draws the bar's frame again: only then
    // is the pointer over it for good.
    await settled(true);
    await page.getByTestId("visual-drag-move").hover();
    await expect(page.getByTestId("visual-drag-hint")).toBeVisible();
    expect((await page.getByTestId("visual-drag-hint").boundingBox())!.width).toBeGreaterThanOrEqual(220);

    // A second drag: "Put back in the box" still puts it back, not only the last drag.
    await dragBar(-30, -20);
    await note.getByRole("button", { name: locale === "ru" ? "Вернуть в окно" : "Put back in the box" }).click();
    await expect.poll(quickBar).toEqual({ positioning: null, position: null });
    await expect(note).toHaveCount(0);
    await expect(standsAt.getByRole("radio", { checked: true })).toHaveText(locale === "ru" ? "В окне диалога" : "In the dialogue box");

    // "In the dialogue box" in the panel does the same.
    await settled(false);
    await dragBar(24, -60);
    await expect(note).toBeVisible();
    await standsAt.getByRole("radio", { name: locale === "ru" ? "В окне диалога" : "In the dialogue box" }).click();
    await expect.poll(async () => (await quickBar()).positioning).toBeNull();
    await expect(note).toHaveCount(0);
  });
}

for (const locale of ["en", "ru"] as const) {
  test(`N1: at 1280×720 only the tutorial's task list scrolls, never over Collapse (${locale})`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByTestId("welcome-start-tutorial").click();
    await expect(page.getByTestId("tutorial-panel")).toBeVisible();
    // Open the longest task so the list has to scroll.
    await page.getByTestId("tutorial-step-add_choice").locator("button.tutorial-step").click();
    const layout = await page.evaluate(() => {
      const panel = document.querySelector<HTMLElement>('[data-testid="tutorial-panel"]')!;
      const list = panel.querySelector<HTMLElement>(".tutorial-steps")!;
      const collapse = document.querySelector<HTMLElement>('[data-testid="tutorial-collapse"]')!.getBoundingClientRect();
      const box = list.getBoundingClientRect();
      const top = document.elementFromPoint(collapse.left + collapse.width / 2, collapse.top + collapse.height / 2);
      return {
        panelScrolls: panel.scrollHeight > panel.clientHeight + 1,
        collapseOutsideList: collapse.bottom <= box.top + 0.5,
        collapseOnTop: top === document.querySelector('[data-testid="tutorial-collapse"]'),
        listOverflow: getComputedStyle(list).overflowY,
      };
    });
    expect(layout).toEqual({ panelScrolls: false, collapseOutsideList: true, collapseOnTop: true, listOverflow: "auto" });
    await page.getByTestId("tutorial-collapse").click();
    await expect(page.getByTestId("tutorial-expand")).toBeVisible();
  });
}
