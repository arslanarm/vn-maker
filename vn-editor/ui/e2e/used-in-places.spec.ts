import { expect, test, type Page } from "@playwright/test";

// #dwdu8szq: a delete confirmation says how many places use the file or character in one line;
// the "Used by" list stays only on the card, under a 12 px semibold section header.

const TEXT = {
  en: {
    open: "Open demo project",
    library: "Library",
    backgrounds: "Backgrounds",
    characters: "Characters",
    del: "Delete",
    anyway: "Delete anyway",
    characterAnyway: "Delete character anyway",
    keep: "Keep",
    cancel: "Cancel",
    usedBy: "Used by:",
    file: (n: number) => `This file is used in ${n} ${n === 1 ? "place" : "places"}.`,
    character: (n: number) => `This character is used in ${n} ${n === 1 ? "place" : "places"}.`,
  },
  ru: {
    open: "Открыть демо-проект",
    library: "Библиотека",
    backgrounds: "Фоны",
    characters: "Персонажи",
    del: "Удалить",
    anyway: "Всё равно удалить",
    characterAnyway: "Всё равно удалить персонажа",
    keep: "Оставить",
    cancel: "Отмена",
    usedBy: "Используется:",
    // 1 месте, 2 местах, 5 местах.
    file: (n: number) => `Файл используется в ${n} ${n % 10 === 1 && n % 100 !== 11 ? "месте" : "местах"}.`,
    character: (n: number) => `Персонаж используется в ${n} ${n % 10 === 1 && n % 100 !== 11 ? "месте" : "местах"}.`,
  },
} as const;

async function openDemo(page: Page, locale: "en" | "ru") {
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
}

/** Appends `count` steps to Rooftop: backgrounds showing `asset`, or lines spoken by `speaker`. */
async function addUses(page: Page, use: { tag: string; asset?: string; speaker?: string; newCharacter?: string }, count: number) {
  await page.evaluate(({ use, count }) => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    s.mutateProject((p: any) => {
      const scene = p.scenes.rooftop;
      const line = scene.steps.find((step: any) => step.speaker);
      const added = Array.from({ length: count }, (_, i) =>
        use.asset
          ? { id: `${use.tag}_${i}`, type: "background", asset: use.asset }
          : { ...line, id: `${use.tag}_${i}`, speaker: use.speaker },
      );
      const characters = use.newCharacter
        ? { ...p.characters, [use.newCharacter]: { ...p.characters.mira, id: use.newCharacter, display_name: "Zed", expressions: {} } }
        : p.characters;
      return { ...p, characters, scenes: { ...p.scenes, rooftop: { ...scene, steps: [...scene.steps, ...added] } } };
    });
  }, { use, count });
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`a used file: one line in the confirmation, the list only on the card under a 12 px header (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.locator(".rail").getByRole("button", { name: text.library, exact: true }).click();
    await page.getByRole("button", { name: text.backgrounds, exact: true }).click();
    await page.getByRole("button", { name: /^bg rooftop/ }).click();
    const detail = page.getByTestId("library-detail");
    const usage = detail.locator(".library-usage");
    const header = usage.locator(":scope > strong");
    await expect(header).toHaveText(text.usedBy);
    const look = await header.evaluate((el) => ({ size: getComputedStyle(el).fontSize, weight: getComputedStyle(el).fontWeight }));
    expect(look).toEqual({ size: "12px", weight: "600" });
    const cardUses = await usage.locator("li").count();
    expect(cardUses).toBe(2);

    await detail.getByRole("button", { name: text.del, exact: true }).click();
    const warning = detail.locator(".reference-warning");
    await expect(warning.getByTestId("delete-used-count")).toHaveText(text.file(2));
    // The list is not repeated in the confirmation, and its header shows once.
    await expect(warning.locator("li")).toHaveCount(0);
    await expect(detail.getByText(text.usedBy, { exact: true })).toHaveCount(1);
    await expect(warning.getByRole("button", { name: text.anyway, exact: true })).toBeVisible();
    await expect(warning.getByRole("button", { name: text.cancel, exact: true })).toBeVisible();
    await warning.getByRole("button", { name: text.cancel, exact: true }).click();
    await expect(warning).toHaveCount(0);

    // Three more uses: 5 places (ru «местах»), still one line.
    await addUses(page, { tag: "more_bg", asset: "assets/images/bg_rooftop.png" }, 3);
    await expect(usage.locator("li")).toHaveCount(5);
    await detail.getByRole("button", { name: text.del, exact: true }).click();
    await expect(warning.getByTestId("delete-used-count")).toHaveText(text.file(5));
  });

  test(`a used character: one line with the right plural in the confirmation (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    // A new character who speaks one line: 1 place (ru «месте»).
    await addUses(page, { tag: "zed_first", speaker: "zed", newCharacter: "zed" }, 1);
    await page.locator(".rail").getByRole("button", { name: text.library, exact: true }).click();
    await page.getByRole("button", { name: text.characters, exact: true }).click();
    await page.getByRole("button", { name: /^Zed/ }).first().click();
    const detail = page.getByTestId("library-detail");
    await detail.getByRole("button", { name: text.del, exact: true }).click();
    const warning = detail.locator(".reference-warning");
    await expect(warning.getByTestId("delete-used-count")).toHaveText(text.character(1));
    await expect(warning.locator("li")).toHaveCount(0);
    await expect(warning.getByRole("button", { name: text.characterAnyway, exact: true })).toBeVisible();

    // Four more lines: 5 places.
    await warning.getByRole("button", { name: text.keep, exact: true }).click();
    await expect(warning).toHaveCount(0);
    await addUses(page, { tag: "zed_more", speaker: "zed" }, 4);
    await detail.getByRole("button", { name: text.del, exact: true }).click();
    await expect(warning.getByTestId("delete-used-count")).toHaveText(text.character(5));
  });
}
