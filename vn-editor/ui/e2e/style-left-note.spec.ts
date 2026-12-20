import { expect, test, type Page } from "@playwright/test";

// #w3djrmeg: after a style, a neutral note counts the pictures the old look
// left unused; "Show in Library" selects them there; Undo takes the note away.

const LEFT = [
  "assets/images/theme_button.png",
  "assets/images/theme_button_hover.png",
  "assets/images/theme_button_pressed.png",
  "assets/images/theme_panel.png",
];

const WORDS = {
  en: {
    demo: "Open demo project",
    screens: "Screens",
    design: "Design",
    styles: "Styles",
    gameLook: "Game look",
    note: "The old look left 4 pictures that are no longer used anywhere.",
    show: "Show in Library",
    dismiss: "Dismiss",
  },
  ru: {
    demo: "Открыть демо-проект",
    screens: "Экраны",
    design: "Дизайн",
    styles: "Стили",
    gameLook: "Оформление игры",
    note: "Прежнее оформление оставило 4 картинки, которые больше нигде не используются.",
    show: "Показать в Библиотеке",
    dismiss: "Скрыть",
  },
} as const;

async function openStyles(page: Page, words: (typeof WORDS)[keyof typeof WORDS]) {
  await page.locator(".rail").getByRole("button", { name: words.screens, exact: true }).click();
  await expect(page.getByRole("button", { name: words.design, exact: true })).toBeVisible();
  await page.getByRole("button", { name: words.styles, exact: true }).click();
  await expect(page.getByTestId("style-gallery")).toBeVisible();
}

async function applyPaper(page: Page) {
  await page.getByTestId("style-card-paper").locator("button.style-card-main").click();
  await page.getByTestId("style-apply").click();
  await expect(page.getByTestId("style-status")).toBeVisible();
}

for (const lang of ["en", "ru"] as const) {
  test(`a style that replaces the demo's dialogue box art leaves a note, Show in Library, Undo (${lang})`, async ({ page }) => {
    const words = WORDS[lang];
    await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
    await page.goto("/");
    await page.getByRole("button", { name: words.demo }).click();
    await openStyles(page, words);
    await expect(page.getByTestId("style-left-note")).toHaveCount(0);

    // Paper has no frames of its own: the demo's box panel and button frames are left.
    await applyPaper(page);
    const note = page.getByTestId("style-left-note");
    await expect(note).toContainText(words.note);
    await expect(note).toHaveAttribute("data-count", String(LEFT.length));
    await expect(note).toHaveAttribute("role", "status");
    await expect(page.getByTestId("style-left-dismiss")).toHaveAttribute("aria-label", words.dismiss);

    // Re-applying the same look leaves nothing more behind.
    await applyPaper(page);
    await expect(note).toHaveCount(0);
    const canUndo = () => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().canUndo as boolean);
    while (await canUndo()) await page.getByTestId("history-undo").click();
    await expect(note).toHaveCount(0);
    await applyPaper(page);
    await expect(note).toHaveAttribute("data-count", String(LEFT.length));

    // Show in Library: the Game look group, those pictures framed, the first in view, no filter.
    await page.getByTestId("style-left-show").filter({ hasText: words.show }).click();
    await expect(page.getByTestId("library-screen")).toBeVisible();
    const look = page.getByTestId("library-game-look");
    await expect(look.getByRole("heading")).toHaveText(words.gameLook);
    // Highlighted cards wear a thin frame; the card open in the inspector is 2 px accent.
    for (const path of LEFT) await expect(look.locator(`[data-asset-path="${path}"]`)).toHaveClass(/\bhighlighted\b/);
    await expect(page.locator(".library-asset-grid .asset-card.highlighted")).toHaveCount(LEFT.length);
    await expect(page.locator(".library-asset-grid .asset-card.active")).toHaveCount(1);
    const selected = look.locator(`[data-asset-path="${LEFT[0]}"]`);
    await expect(selected).toHaveClass(/\bactive\b/);
    await expect(selected).toHaveClass(/\bhighlighted\b/);
    const frames = await selected.evaluate((el) => {
      const probe = document.createElement("span");
      probe.style.color = "var(--v2-here)";
      el.parentElement!.appendChild(probe);
      const accent = getComputedStyle(probe).color;
      probe.remove();
      const own = getComputedStyle(el);
      return { border: own.borderTopColor, shadow: own.boxShadow, accent };
    });
    expect(frames.border).toBe(frames.accent);
    expect(frames.shadow).toContain("1px inset");
    const other = look.locator(`[data-asset-path="${LEFT[1]}"]`);
    const thin = await other.evaluate((el) => {
      const own = getComputedStyle(el);
      return { border: own.borderTopColor, shadow: own.boxShadow };
    });
    expect(thin.border).toBe("rgb(169, 169, 174)");
    expect(thin.shadow).toBe("none");
    await expect(selected).toBeInViewport();
    await expect(page.getByTestId("library-no-licence")).not.toHaveAttribute("aria-pressed", "true");
    // Picking another card ends the group selection; nothing was deleted.
    await page.locator(".library-asset-grid .asset-card:not(.active) .asset-card-pick").first().click();
    await expect(page.locator(".library-asset-grid .asset-card.active")).toHaveCount(1);
    await expect(page.locator(".library-asset-grid .asset-card.highlighted")).toHaveCount(0);
    const assets = await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.assets.map((a: { path: string }) => a.path));
    for (const path of LEFT) expect(assets).toContain(path);

    // The note is still there back on Styles; Undo of the style takes it away.
    await openStyles(page, words);
    await expect(note).toHaveAttribute("data-count", String(LEFT.length));
    await page.getByTestId("history-undo").click();
    await expect(note).toHaveCount(0);

    // Dismiss hides it for good.
    await applyPaper(page);
    await expect(note).toBeVisible();
    await page.getByTestId("style-left-dismiss").click();
    await expect(note).toHaveCount(0);
  });
}
