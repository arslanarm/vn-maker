/** Small annoyances of the artist walk in Scenes and the Library (#qf5f34m2). */
import { expect, test, type Locator, type Page } from "@playwright/test";

async function openDemo(page: Page, locale: "en" | "ru" = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.locator(".v2-shell")).toBeVisible();
}

/** Other steps for the open scene. */
const setSteps = (page: Page, steps: unknown[]) =>
  page.evaluate((next) => {
    const { sceneId, mutateProject } = (window as any).__VN_EDITOR_STORE__.getState();
    mutateProject((project: any) => ({ ...project, scenes: { ...project.scenes, [sceneId]: { ...project.scenes[sceneId], steps: next } } }));
  }, steps);

const lines = (count: number) => Array.from({ length: count }, (_, at) => ({ type: "line", id: `l${at}`, text: `Line ${at + 1}` }));
const box = async (item: Locator) => (await item.boundingBox())!;
const settled = (page: Page) => expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-still-settled", "1");

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`the strip's scrollbar has its own room, off the ways out (${width}x${height})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openDemo(page);
    await setSteps(page, lines(20));
    await expect(page.getByTestId("moment-19")).toBeAttached();
    const scroll = page.locator(".v2-moments-scroll");
    expect(await scroll.evaluate((list) => list.scrollWidth > list.clientWidth)).toBe(true);
    await scroll.evaluate((list) => list.scrollTo({ left: list.scrollWidth }));
    const way = page.locator('[data-testid^="moment-next-"]').first();
    await expect(way).toBeInViewport({ ratio: 1 });
    const [list, button] = [await box(scroll), await box(way)];
    // WebKitGTK draws the bar over the lowest pixels of the list.
    const bar = { top: list.y + list.height - 11, bottom: list.y + list.height };
    expect(button.y >= bar.bottom || button.y + button.height <= bar.top).toBe(true);
    await way.click({ trial: true });
  });
}

test("the tutorial's Show buttons stand clear of the list's scrollbar", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("welcome-start-tutorial").click();
  const list = page.locator(".tutorial-steps");
  await expect(list).toBeVisible();
  const right = await list.evaluate((element) => element.getBoundingClientRect().left + element.clientWidth);
  for (const button of await list.getByRole("button").all()) {
    const place = await box(button);
    expect(right - (place.x + place.width)).toBeGreaterThanOrEqual(11);
  }
});

for (const { locale, words } of [
  { locale: "en" as const, words: "After moment 5" },
  { locale: "ru" as const, words: "после момента 5" },
]) {
  test(`the menu of new moments names the card it was opened at (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(() => {
      const { sceneId, mutateProject } = (window as any).__VN_EDITOR_STORE__.getState();
      mutateProject((project: any) => ({ ...project, scenes: { ...project.scenes, [sceneId]: { ...project.scenes[sceneId], exit: { type: "end" } } } }));
    });
    // The fifth card only remembers a value: a new moment used to be "after 4".
    await setSteps(page, [...lines(4), { type: "set", id: "v", variable: "", value: false }]);
    await expect(page.getByTestId("moment-4")).toBeVisible();
    await page.getByTestId("moment-strip").getByRole("button", { name: locale === "ru" ? "Новый момент" : "New moment" }).click();
    await expect(page.locator(".v2-add-menu")).toContainText(new RegExp(words, "i"));
  });

  test(`the value to remember has its name over it (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().addVariable({ id: "key", kind: "bool", default: false }));
    await setSteps(page, [...lines(1), { type: "set", id: "v", variable: "key", value: true }]);
    await page.getByRole("button", { name: locale === "ru" ? "Показать все шаги" : "Show every step" }).click();
    await page.getByTestId("strip-step-1").click();
    await expect(page.locator('label:has([data-issue-field="value"])')).toContainText(locale === "ru" ? "Значение" : "Value");
  });
}

test("the buttons of the picture window stay in place while a picture comes in", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Show every step" }).click();
  await page.getByTestId("strip-step-0").click();
  await page.getByTestId("stage-inspector").getByRole("button", { name: "Choose Background image" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose image" });
  const use = dialog.getByRole("button", { name: "Use selected" });
  const picture = dialog.locator(".asset-preview-image");
  await expect(picture).toBeVisible();
  const before = await box(use);
  // Where the button is in the very frame of the choice, and with the picture in.
  const first = await dialog.getByRole("option", { name: /anna_smile/ }).evaluate(async (tile: HTMLElement) => {
    tile.click();
    await new Promise((resolve) => requestAnimationFrame(resolve));
    return [...document.querySelectorAll<HTMLElement>(".asset-modal-preview .row button")][0].getBoundingClientRect().y;
  });
  expect(first).toBeCloseTo(before.y, 0);
  await expect(dialog.locator(".asset-modal-name")).toContainText("anna_smile");
  await expect(dialog.locator(".asset-modal-name")).toContainText("×");
  expect((await box(use)).y).toBeCloseTo(before.y, 0);
});

test("the formatting bar covers no other answer", async ({ page }) => {
  await openDemo(page);
  await setSteps(page, [...lines(1), { type: "choice", id: "c", options: ["One", "Two", "Three"].map((label) => ({ label, then: "continue" })) }]);
  await page.getByTestId("moment-1").click();
  await settled(page);
  await expect(page.locator('[data-stage-item="game.choice.2"]')).toBeAttached({ timeout: 15_000 });
  const answers = await Promise.all([0, 1, 2].map((at) => box(page.locator(`[data-stage-item="game.choice.${at}"]`))));
  for (const at of [0, 1, 2]) {
    await page.mouse.click(answers[at].x + answers[at].width / 2, answers[at].y + answers[at].height / 2);
    await expect(page.locator(".stage-text-field")).toBeFocused();
    await expect(page.locator(".stage-text-field")).toHaveText(["One", "Two", "Three"][at]);
    const bar = await box(page.locator(".stage-format-place"));
    for (const answer of answers) {
      expect(bar.y + bar.height <= answer.y + 1 || bar.y >= answer.y + answer.height - 1, `answer ${at + 1}`).toBe(true);
    }
    await page.keyboard.press("Escape");
    await expect(page.locator(".stage-text-field")).toHaveCount(0);
  }
});

test("Ctrl+A selects a field's words, never the editor's own", async ({ page }) => {
  await openDemo(page);
  const selected = () => page.evaluate(() => String(window.getSelection()));
  await page.locator(".scene-list button").first().focus();
  await page.keyboard.press("Control+a");
  expect(await selected()).toBe("");
  const search = page.getByPlaceholder("Search the shelf");
  await search.fill("bg");
  await page.keyboard.press("Control+a");
  expect(await search.evaluate((field: HTMLInputElement) => [field.selectionStart, field.selectionEnd])).toEqual([0, 2]);
});

test("lists of scenes say their titles, without technical names", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Project", exact: true }).click();
  const options = page.locator('[data-project-field="start_scene"] option');
  await expect(options).toHaveText(["Hallway", "Rooftop", "Talking with Anna"]);
});
