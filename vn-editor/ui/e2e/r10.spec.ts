import { expect, test } from "@playwright/test";

test("Welcome rows are wide and Help does not overlap the title at 1440 and 1280", async ({ page }) => {
  for (const [w, h] of [[1440, 900], [1280, 720]] as const) {
    await page.setViewportSize({ width: w, height: h });
    await page.goto("/");
    for (const id of ["welcome-start-tutorial", "welcome-open-example", "welcome-new-empty"]) {
      const box = await page.getByTestId(id).boundingBox();
      if (!box) throw new Error(`no ${id}`);
      expect(box.width).toBeGreaterThanOrEqual(300);
    }
    const title = await page.locator(".v2-welcome h1").boundingBox();
    const help = await page.getByTestId("help-button").boundingBox();
    expect(title && help).toBeTruthy();
    const overlap = !(help!.x >= title!.x + title!.width || help!.x + help!.width <= title!.x || help!.y >= title!.y + title!.height || help!.y + help!.height <= title!.y);
    expect(overlap).toBe(false);
  }
});



test("Tutorial at 1280 ru fits the panel; every task folds and hints are current", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption("ru");
  await page.getByTestId("welcome-start-tutorial").click();
  await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  const layout = await page.evaluate(() => {
    const panel = document.querySelector('[data-testid="tutorial-panel"]') as HTMLElement;
    const collapse = document.querySelector('[data-testid="tutorial-collapse"]')!.getBoundingClientRect();
    return { fits: panel.scrollWidth <= panel.clientWidth, right: collapse.right, vw: innerWidth };
  });
  expect(layout.fits).toBe(true);
  expect(layout.right).toBeLessThanOrEqual(layout.vw);
  const ids = ["change_line", "add_choice", "swap_background", "apply_style", "change_box_colour", "move_quick_bar", "press_play", "export_web"];
  for (const id of ids) {
    await page.getByTestId(`tutorial-step-${id}`).locator("button.tutorial-step").click();
    const open = page.getByTestId(`tutorial-step-${id}`).locator(".tutorial-task-open");
    if (await open.count()) {
      const hint = (await open.locator("p").textContent()) ?? "";
      expect(hint).not.toMatch(/welcome|workshop|\bWeb\b|Настроить/);
    }
    if (id === "press_play") await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().closePreview());
    if (id === "export_web") await page.getByTestId("export-close").click();
    await page.getByTestId("tutorial-collapse").click();
    await expect(page.getByTestId("tutorial-expand")).toBeVisible();
    await page.getByTestId("tutorial-expand").click();
    await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  }
});

test("Tutorial Show me scrolls and focuses the step field above the fold at 1280 ru", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption("ru");
  await page.getByTestId("welcome-start-tutorial").click();
  const cases: [string, string, string][] = [["change_line", "text", '[data-issue-field="text"]'], ["swap_background", "asset", '[data-issue-field="asset"] button'], ["add_choice", "options[0].label", '[data-issue-field="options[0].label"]']];
  for (const [step, field, selector] of cases) {
    await page.getByTestId(`tutorial-step-${step}`).locator("button.tutorial-step").click();
    await page.getByTestId(`tutorial-show-${step}`).click();
    const input = page.locator(selector).first();
    await expect(input).toBeFocused();
    const rect = await page.evaluate((sel) => {
      const el = document.querySelector(sel) as HTMLElement | null;
      if (!el) return false;
      const content = (el.closest(".content") ?? el.closest(".v2-panel")?.querySelector(".content")) as HTMLElement | null;
      const panel = document.querySelector('[data-testid="tutorial-panel"]') as HTMLElement | null;
      if (!content) return false;
      const e = el.getBoundingClientRect();
      const c = content.getBoundingClientRect();
      const foldTop = panel?.getBoundingClientRect().top ?? c.bottom;
      const ok = e.top >= c.top - 1 && e.bottom <= Math.min(c.bottom, foldTop) + 1;
      return { ok, e: [e.top, e.bottom], c: [c.top, c.bottom], foldTop };
    }, selector);
    expect(rect, JSON.stringify(rect)).toMatchObject({ ok: true });
  }
});

test("A-38 (R10): Play from here tooltip and accessible name include the scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  const play = page.locator("header").getByRole("button", { name: /Play from here:/ });
  await expect(play).toBeVisible();
  // F15 (#saacb2uc): in Scenes the label also names the selected moment.
  await expect(play).toHaveAttribute("title", "Play from here: Rooftop, moment 1");
  await expect(play).toHaveAttribute("aria-label", "Play from here: Rooftop, moment 1");
  await expect(play).toHaveText("Play from here");
  await page.locator(".scene-list").getByRole("button", { name: /Talking with Anna/ }).click();
  await expect(play).toHaveAttribute("aria-label", "Play from here: Talking with Anna, moment 1");
});
