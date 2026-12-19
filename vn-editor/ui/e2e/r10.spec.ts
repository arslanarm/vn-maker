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
    // The title only opens the task (QA M1): nothing to close afterwards.
    const after = await page.evaluate(() => {
      const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      return { preview: state.preview !== null, export: state.tab === "export" };
    });
    expect(after, id).toEqual({ preview: false, export: false });
    await page.getByTestId("tutorial-collapse").click();
    await expect(page.getByTestId("tutorial-expand")).toBeVisible();
    await page.getByTestId("tutorial-expand").click();
    await expect(page.getByTestId("tutorial-panel")).toBeVisible();
  }
});

test("Tutorial Show me lands on a visible stage or shelf target, not under the tutorial, at 1280 ru (QA M1)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption("ru");
  await page.getByTestId("welcome-start-tutorial").click();
  // What each Show me lands on: typing the line, typing the last answer, the shelf's pictures.
  const cases: [string, string][] = [
    ["change_line", '[data-testid="stage-text"] .stage-text-field'],
    ["add_choice", '[data-testid="stage-answer-text"] .stage-text-field'],
    ["swap_background", '[data-testid="stage-shelf"] [role="radio"][aria-checked="true"]'],
  ];
  for (const [step, selector] of cases) {
    await page.getByTestId(`tutorial-step-${step}`).locator("button.tutorial-step").click();
    await page.getByTestId(`tutorial-show-${step}`).click();
    const target = page.locator(selector).first();
    await expect(target).toBeVisible({ timeout: 15_000 });
    if (step === "swap_background") await expect(target).toHaveText("Картинки");
    else await expect(target).toBeFocused();
    // In view, and the open tutorial doesn't cover it.
    const placed = await target.evaluate((el) => {
      const r = el.getBoundingClientRect();
      const tutorial = document.querySelector('[data-testid="tutorial-panel"]')!.getBoundingClientRect();
      const overlaps = !(r.right <= tutorial.left || r.left >= tutorial.right || r.bottom <= tutorial.top || r.top >= tutorial.bottom);
      return { inView: r.top >= 0 && r.bottom <= innerHeight && r.left >= 0 && r.right <= innerWidth, overlaps };
    });
    expect(placed, `${step} ${JSON.stringify(placed)}`).toEqual({ inView: true, overlaps: false });
    await page.keyboard.press("Escape");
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
