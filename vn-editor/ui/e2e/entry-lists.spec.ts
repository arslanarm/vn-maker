import { expect, test, type Page } from "@playwright/test";

type State = {
  snapshot: { screens: any; theme: any } | null;
  dirty: boolean;
  canUndo: boolean;
  historyRevision: number;
  visualSelectedId: string | null;
  visualCredits: { part: number; entry: number } | null;
  visualSplashEntry: number;
};
const state = (page: Page): Promise<State> =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => State } }).__VN_EDITOR_STORE__.getState());
const focusIssue = (page: Page, field: string) =>
  page.evaluate((field) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { focusIssue: (issue: unknown) => void } } }).__VN_EDITOR_STORE__.getState();
    store.focusIssue({ kind: field.startsWith("credits") || field.startsWith("splash") || field.startsWith("achievements") || field.startsWith("jukebox") ? "screens_invalid" : "theme_invalid", field, severity: "warning", message: "probe" });
  }, field);

async function openScreens(page: Page, lang: "en" | "ru", card: string) {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await page.getByRole("button", { name: lang === "ru" ? "Экраны" : "Screens", exact: true }).click();
  await page.getByTestId(`strip-card-${card}`).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: clicking a credits entry edits that entry and adds no dirty/undo state`, async ({ page }) => {
    await openScreens(page, lang, "extras");
    // Problems opens the credits tab at entry 3 without editing anything.
    await focusIssue(page, "credits[0].sections[2].heading");
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /tab=credits/);
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Часть 1 из 1" : "Part 1 of 1" })).toHaveText(lang === "ru" ? "Часть 1 из 1" : "Part 1 of 1");
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Запись 3 из 3" : "Entry 3 of 3" })).toHaveText(lang === "ru" ? "Запись 3 из 3" : "Entry 3 of 3");
    await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "2");
    const before = await state(page);
    expect(before.dirty).toBe(false);
    expect(before.canUndo).toBe(false);

    const frame = page.frameLocator('iframe[title="player-preview"]');
    const box = (await frame.locator('.mock-credit-entry[data-part="0"][data-entry="0"]').boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await state(page)).visualCredits).toEqual({ part: 0, entry: 0 });
    const afterClick = await state(page);
    expect(afterClick.dirty).toBe(false);
    expect(afterClick.canUndo).toBe(false);
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Запись 1 из 3" : "Entry 1 of 3" })).toHaveText(lang === "ru" ? "Запись 1 из 3" : "Entry 1 of 3");
    await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "0");

    const heading = inspector.locator('[data-setting-path="credits[].sections[].heading"] input, [data-setting-path="credits[].sections[].heading"] textarea').first();
    const original = (await state(page)).snapshot!.screens.credits[0].sections;
    await expect(heading).toHaveValue(original[0].heading);
    await heading.fill("Edited entry");
    await expect.poll(async () => (await state(page)).snapshot!.screens.credits[0].sections[0].heading).toBe("Edited entry");
    const after = await state(page);
    expect(after.snapshot!.screens.credits[0].sections[1]).toEqual(original[1]);
    expect(after.snapshot!.screens.credits[0].sections[2]).toEqual(original[2]);
  });

  test(`${lang}: a second credits part labels Part 2 of 2 and Entry 2 of 2`, async ({ page }) => {
    await openScreens(page, lang, "extras");
    await page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setScreens: (s: any) => void; snapshot: { screens: any } } } }).__VN_EDITOR_STORE__.getState();
      const screens = store.snapshot.screens;
      store.setScreens({ ...screens, credits: [...screens.credits, { id: "part2", title: "Part two", sections: [{ heading: "One", body: "First body" }, { heading: "Two", body: "Second body" }] }] });
    });
    await focusIssue(page, "credits[1].sections[1].heading");
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Часть 2 из 2" : "Part 2 of 2" })).toHaveText(lang === "ru" ? "Часть 2 из 2" : "Part 2 of 2");
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Запись 2 из 2" : "Entry 2 of 2" })).toContainText(lang === "ru" ? "Запись 2 из 2" : "Entry 2 of 2");
    await expect(page.getByTestId("visual-outline-row")).toHaveAttribute("data-visual-row", "1");
    const heading = inspector.locator('[data-setting-path="credits[].sections[].heading"] input, [data-setting-path="credits[].sections[].heading"] textarea').first();
    await expect(heading).toHaveValue("Two");
  });

  test(`${lang}: splash next/previous switch the entry and preview without touching the project`, async ({ page }) => {
    await openScreens(page, lang, "splash");
    await page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setScreens: (s: any) => void; snapshot: { screens: any } } } }).__VN_EDITOR_STORE__.getState();
      const screens = store.snapshot.screens;
      store.setScreens({ ...screens, splash: [...screens.splash, { id: "second", text: "Second splash", click_to_continue: false, duration_ms: 0 }] });
    });
    await focusIssue(page, "splash[0].text");
    const inspector = page.getByTestId("v2-inspector");
    await expect.poll(async () => (await state(page)).visualSplashEntry).toBe(0);
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Запись 1 из 2" : "Entry 1 of 2" })).toContainText(lang === "ru" ? "Запись 1 из 2" : "Entry 1 of 2");
    const before = await state(page);
    const prev = page.getByTestId("splash-entry-prev");
    const next = page.getByTestId("splash-entry-next");
    await expect(prev).toBeDisabled();
    await expect(prev).toHaveAttribute("aria-disabled", "true");
    await expect(next).toHaveAttribute("aria-disabled", "false");
    await expect(next).toHaveAttribute("aria-label", lang === "ru" ? "Следующая запись" : "Next entry");
    const heading = inspector.locator("h4.v2-group-heading").filter({ hasText: lang === "ru" ? "Запись 1 из 2" : "Entry 1 of 2" });
    const headingBox = (await heading.boundingBox())!;
    const scroller = (await inspector.locator(".v2-inspector-scroll").boundingBox())!;
    for (const button of [prev, next]) {
      const box = (await button.boundingBox())!;
      expect(box.width).toBeGreaterThanOrEqual(24);
      expect(box.height).toBeGreaterThanOrEqual(24);
      expect(box.y).toBeGreaterThanOrEqual(scroller.y - 1);
      expect(box.y + box.height).toBeLessThanOrEqual(scroller.y + scroller.height + 1);
      expect(Math.abs((box.y + box.height / 2) - (headingBox.y + headingBox.height / 2))).toBeLessThanOrEqual(1);
      expect(box.x).toBeGreaterThanOrEqual(headingBox.x);
      expect(box.x + box.width).toBeLessThanOrEqual(headingBox.x + headingBox.width + 1);
    }
    await next.focus();
    await page.keyboard.press("Tab");
    await page.keyboard.press("Shift+Tab");
    await expect.poll(() => next.evaluate((el) => el.matches(":focus-visible"))).toBe(true);
    const outline = await next.evaluate((el) => {
      const style = getComputedStyle(el);
      return `${style.outlineStyle} ${style.outlineWidth}`;
    });
    expect(outline).toBe("solid 2px");
    await next.click();
    await expect.poll(async () => (await state(page)).visualSplashEntry).toBe(1);
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("splash.text.second");
    await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /splash_entry=1/);
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Запись 2 из 2" : "Entry 2 of 2" })).toContainText(lang === "ru" ? "Запись 2 из 2" : "Entry 2 of 2");
    await expect(next).toBeDisabled();
    await expect(next).toHaveAttribute("aria-disabled", "true");
    await expect(prev).toHaveAttribute("aria-disabled", "false");
    const after = await state(page);
    expect(after.snapshot).toEqual(before.snapshot);
    expect(after.dirty).toBe(before.dirty);
    expect(after.canUndo).toBe(before.canUndo);
    expect(after.historyRevision).toBe(before.historyRevision);
    await prev.click();
    await expect.poll(async () => (await state(page)).visualSplashEntry).toBe(0);
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Запись 1 из 2" : "Entry 1 of 2" })).toBeVisible();
  });

  test(`${lang}: selecting an achievement opens the Achievements tab with a frame on its card`, async ({ page }) => {
    await openScreens(page, lang, "extras");
    await focusIssue(page, "achievements[1].title");
    const inspector = page.getByTestId("v2-inspector");
    const frameEl = page.locator('iframe[title="player-preview"]');
    await expect(frameEl).toHaveAttribute("src", /tab=achievements/);
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Достижение 2 из 3" : "Achievement 2 of 3" })).toHaveText(lang === "ru" ? "Достижение 2 из 3" : "Achievement 2 of 3");
    const selectedId = (await state(page)).visualSelectedId;
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", selectedId!);
    const frame = page.frameLocator('iframe[title="player-preview"]');
    const firstCard = frame.locator('.mock-achievement-card[data-id="rooftop_talk"]');
    await expect(firstCard).toBeVisible();
    const before = await state(page);
    const box = (await firstCard.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("extras.achievement.rooftop_talk");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "extras.achievement.rooftop_talk");
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: lang === "ru" ? "Достижение 1 из 3" : "Achievement 1 of 3" })).toHaveText(lang === "ru" ? "Достижение 1 из 3" : "Achievement 1 of 3");
    const after = await state(page);
    expect(after.snapshot).toEqual(before.snapshot);
    expect(after.dirty).toBe(before.dirty);
    expect(after.canUndo).toBe(before.canUndo);
    const title = inspector.locator('[data-setting-path="achievements[].title"] input, [data-setting-path="achievements[].title"] textarea').first();
    const screens = after.snapshot!.screens;
    await expect(title).toHaveValue(screens.achievements[0].title);
    await title.fill("Edited achievement");
    await expect.poll(async () => (await state(page)).snapshot!.screens.achievements[0].title).toBe("Edited achievement");
    const edited = (await state(page)).snapshot!.screens;
    expect(edited.achievements[1].title).toBe(screens.achievements[1].title);
    expect(edited.achievements[2].title).toBe(screens.achievements[2].title);
  });

  test(`${lang}: clicking a title button frames it, shows Button N of M and edits its word`, async ({ page }) => {
    await openScreens(page, lang, "title");
    const frame = page.frameLocator('iframe[title="player-preview"]');
    const button = frame.locator('[data-mock-title-button="continue"]');
    await expect(button).toBeVisible();
    const box = (await button.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    await expect.poll(async () => (await state(page)).visualSelectedId).toBe("title.button.continue");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "title.button.continue");
    const inspector = page.getByTestId("v2-inspector");
    const theme = (await state(page)).snapshot!.theme;
    const total = theme.title.buttons.length;
    const label = lang === "ru" ? `Кнопка 2 из ${total}` : `Button 2 of ${total}`;
    await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: label })).toHaveText(label);
    const field = inspector.locator('[data-setting-path="title.buttons[].label"] input, [data-setting-path="title.buttons[].label"] textarea').first();
    await expect(field).toBeVisible();
    const beforeButtons = (await state(page)).snapshot!.theme.title.buttons;
    await field.fill("Edited button");
    await expect.poll(async () => (await state(page)).snapshot!.theme.title.buttons[1].label).toBe("Edited button");
    const afterButtons = (await state(page)).snapshot!.theme.title.buttons;
    expect(afterButtons[0].label).toBe(beforeButtons[0].label);
    expect(afterButtons[2].label).toBe(beforeButtons[2].label);
  });
}

test("verified item lists: track, achievement and title button edit the clicked item with N of M labels", async ({ page }) => {
  await openScreens(page, "en", "extras");
  const inspector = page.getByTestId("v2-inspector");
  // Achievement 2
  await focusIssue(page, "achievements[1].title");
  await expect.poll(async () => (await state(page)).visualSelectedId).toMatch(/^extras\.achievement\./);
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /tab=achievements/);
  await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: "Achievement 2 of 3" })).toHaveText("Achievement 2 of 3");
  const title = inspector.locator('[data-setting-path="achievements[].title"] input, [data-setting-path="achievements[].title"] textarea').first();
  const screensBefore = (await state(page)).snapshot!.screens;
  await expect(title).toHaveValue(screensBefore.achievements[1].title);
  await title.fill("Edited achievement");
  await expect.poll(async () => (await state(page)).snapshot!.screens.achievements[1].title).toBe("Edited achievement");
  expect((await state(page)).snapshot!.screens.achievements[0].title).toBe(screensBefore.achievements[0].title);
  // Track 2
  await focusIssue(page, "jukebox.tracks[1].title");
  await expect.poll(async () => (await state(page)).visualSelectedId).toMatch(/^extras\.jukebox\.track\./);
  await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: "Track 2 of 2" })).toHaveText("Track 2 of 2");
  const trackTitle = inspector.locator('[data-setting-path="jukebox.tracks[].title"] input, [data-setting-path="jukebox.tracks[].title"] textarea').first();
  const tracksBefore = (await state(page)).snapshot!.screens.jukebox.tracks;
  await expect(trackTitle).toHaveValue(tracksBefore[1].title);
  await trackTitle.fill("Edited track");
  await expect.poll(async () => (await state(page)).snapshot!.screens.jukebox.tracks[1].title).toBe("Edited track");
  expect((await state(page)).snapshot!.screens.jukebox.tracks[0].title).toBe(tracksBefore[0].title);
  // Title button 2 from Problems opens its inspector on the title screen.
  await focusIssue(page, "title.buttons[1].label");
  await expect.poll(async () => (await state(page)).visualSelectedId).toMatch(/^title\.button\./);
  const owner = (await state(page)).visualSelectedId;
  const action = owner?.slice("title.button.".length);
  const theme = (await state(page)).snapshot!.theme;
  const total = theme.title.buttons.length;
  const at = theme.title.buttons.findIndex((button: { action?: string }) => button.action === action);
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-screen", "title");
  await expect(inspector.locator(".v2-inspector-group h4").filter({ hasText: `Button ${at + 1} of ${total}` })).toHaveText(`Button ${at + 1} of ${total}`);
  const beforeButtons = (await state(page)).snapshot!.theme.title.buttons;
  const label = inspector.locator('[data-setting-path="title.buttons[].label"] input, [data-setting-path="title.buttons[].label"] textarea').first();
  await label.fill("Edited button");
  await expect.poll(async () => (await state(page)).snapshot!.theme.title.buttons[at].label).toBe("Edited button");
  expect((await state(page)).snapshot!.theme.title.buttons[0].label).toBe(beforeButtons[0].label);
  expect((await state(page)).snapshot!.theme.title.buttons[2].label).toBe(beforeButtons[2].label);
});
