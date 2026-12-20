// Per-asset author and licence (format v10, `spec/asset-credits` §7, #itrtuxc5).
import { expect, test, type Page } from "@playwright/test";

const L = {
  en: {
    open: "Open demo project",
    library: "Library",
    problems: /Problems/,
    exportBtn: "Export",
    choose: "Choose folder…",
    start: "Export for Browser",
    authorIssue: /“bg rooftop” is CC BY 4\.0 but has no author\. Add the author\./,
    hintBy: "Credit the author.",
    themeLine: "The font's licence is set in the theme: LiberationSerif-LICENSE.txt.",
    openTheme: "Open in theme",
    removeEntry: "Remove entry",
    confirm: (n: number) => `Mark ${n} files without a licence as your work? Files that already have a licence won't change.`,
    done: (n: number) => `${n} files marked as your work.`,
    chip: (n: number) => `No licence (${n})`,
    none: "Every file already has a licence",
  },
  ru: {
    open: "Открыть демо-проект",
    library: "Библиотека",
    problems: /Проблемы/,
    exportBtn: "Экспорт",
    choose: "Выбрать папку…",
    start: "Экспортировать для Браузер",
    authorIssue: /У «bg rooftop» лицензия CC BY 4\.0, но не указан автор\. Укажите автора\./,
    hintBy: "Нужно указать автора.",
    themeLine: "Лицензия шрифта задана в теме: LiberationSerif-LICENSE.txt.",
    openTheme: "Открыть в теме",
    removeEntry: "Убрать запись",
    confirm: (n: number) => new RegExp(`^Отметить ${n} файл\\S* без лицензии как вашу работу\\? Файлы, у которых лицензия уже есть, не изменятся\\.$`),
    done: (n: number) => new RegExp(`^${n} файл\\S* отмечен\\S* как ваша работа\\.`),
    chip: (n: number) => `Без лицензии (${n})`,
    none: "У всех файлов уже указана лицензия",
  },
} as const;

type Lang = keyof typeof L;

async function openLibrary(page: Page, lang: Lang) {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: L[lang].open }).click();
  await page.getByRole("button", { name: L[lang].library, exact: true }).click();
}

async function pickCard(page: Page, tab: string, path: string) {
  await page.getByTestId(`library-tab-${tab}`).click();
  await page.locator(`.asset-card[data-asset-path="${path}"] .asset-card-pick`).click();
}

const credits = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.project.meta.assets ?? null);

const ROOFTOP = "assets/images/bg_rooftop.png";

for (const lang of ["en", "ru"] as const) {
  const l = L[lang];

  test(`asset credits: a licence on a card goes into licenses/CREDITS.md at export (${lang})`, async ({ page }) => {
    await openLibrary(page, lang);
    await pickCard(page, "backgrounds", ROOFTOP);
    const block = page.getByTestId("asset-credit");
    // Only the licence until one is picked.
    await expect(block.locator("[data-credit-field]")).toHaveCount(1);
    await block.locator("[data-credit-field=licence]").selectOption("cc_by");
    await expect(page.getByTestId("asset-credit-hint")).toHaveText(l.hintBy);
    await block.locator("[data-credit-field=author]").fill("Jane Doe");
    await block.locator("[data-credit-field=source]").fill("https://example.org/rooftop");
    await expect(page.locator(`.asset-card[data-asset-path="${ROOFTOP}"] [data-testid=asset-credit-badge]`)).toHaveAttribute("data-licence", "cc_by");
    expect(await credits(page)).toEqual({ [ROOFTOP]: { licence: "cc_by", author: "Jane Doe", source: "https://example.org/rooftop" } });

    await page.getByRole("button", { name: l.exportBtn, exact: true }).click();
    await page.getByRole("button", { name: l.choose }).click();
    await page.getByRole("button", { name: l.start }).click();
    await expect(page.getByTestId("export-again")).toBeVisible();
    const file = await page.evaluate(() => (window as unknown as { __VN_EDITOR_MOCK__: { lastExportCredits: () => string | null } }).__VN_EDITOR_MOCK__.lastExportCredits());
    expect(file).toContain("# Credits\n\n## Assets\n\n### CC BY 4.0\n- assets/images/bg_rooftop.png — Jane Doe — https://example.org/rooftop — https://creativecommons.org/licenses/by/4.0/\n");
    // The demo's hand-written credits file follows as "Other notes".
    expect(file).toContain("\n## Other notes\n\n");
  });

  test(`asset credits: CC BY without an author → Problems → the author field; filling it clears the problem (${lang})`, async ({ page }) => {
    await openLibrary(page, lang);
    await pickCard(page, "backgrounds", ROOFTOP);
    await page.getByTestId("asset-credit").locator("[data-credit-field=licence]").selectOption("cc_by");
    await expect(page.getByTestId("asset-credit-issue-author")).toHaveText(l.authorIssue);
    // Somewhere else, then back through Problems.
    await page.getByTestId("library-tab-music").click();
    await page.locator(".rail").getByRole("button", { name: l.problems }).click();
    const card = page.getByTestId("problem-card").filter({ hasText: l.authorIssue });
    await expect(card).toHaveCount(1);
    await expect(card.getByTestId("problem-fill-credits")).toHaveCount(0);
    await card.getByTestId("problem-action").click();
    const author = page.getByTestId("asset-credit").locator("[data-credit-field=author]");
    await expect(author).toBeFocused();
    await expect(page.locator(`.asset-card[data-asset-path="${ROOFTOP}"]`)).toHaveClass(/active/);
    await author.pressSequentially("Jane");
    await expect(page.getByTestId("asset-credit-issue-author")).toHaveCount(0);
    await expect.poll(() => page.evaluate(() =>
      (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().snapshot.issues
        .filter((issue: { kind: string }) => issue.kind === "missing_credits").length)).toBe(0);
  });

  test(`asset credits: leaving a field trims its edges; spaces alone keep the problem (${lang})`, async ({ page }) => {
    await openLibrary(page, lang);
    await pickCard(page, "backgrounds", ROOFTOP);
    const block = page.getByTestId("asset-credit");
    await block.locator("[data-credit-field=licence]").selectOption("cc_by");
    const author = block.locator("[data-credit-field=author]");
    await author.fill("   ");
    await block.locator("[data-credit-field=source]").click();
    await expect(page.getByTestId("asset-credit-issue-author")).toHaveText(l.authorIssue);
    expect(await credits(page)).toEqual({ [ROOFTOP]: { licence: "cc_by" } });
    await author.fill("  Jane Doe ");
    await block.locator("[data-credit-field=source]").click();
    await expect(author).toHaveValue("Jane Doe");
    await expect(page.getByTestId("asset-credit-issue-author")).toHaveCount(0);
    expect(await credits(page)).toEqual({ [ROOFTOP]: { licence: "cc_by", author: "Jane Doe" } });
  });

  test(`asset credits: "all the rest is my work" asks with the count, marks only files without a licence, one Undo (${lang})`, async ({ page }) => {
    await openLibrary(page, lang);
    await pickCard(page, "backgrounds", ROOFTOP);
    await page.getByTestId("asset-credit").locator("[data-credit-field=licence]").selectOption("cc0");
    const chip = page.getByTestId("library-no-licence");
    const chipText = (await chip.innerText()).trim();
    const count = Number(/\((\d+)\)/.exec(chipText)?.[1]);
    expect(count).toBeGreaterThan(1);
    await expect(chip).toHaveText(l.chip(count));

    // The chip lists the files without a licence across sections. It is a
    // filter: pressed while on (aria-pressed and a look of its own), released after.
    const look = () => chip.evaluate((node) => {
      const style = getComputedStyle(node);
      return `${style.backgroundColor} ${style.fontWeight}`;
    });
    await expect(chip).toHaveAttribute("aria-pressed", "false");
    const off = await look();
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(0, 0);
    expect(await look()).not.toBe(off);
    await expect(page.locator(".library-asset-grid .asset-card")).toHaveCount(count);
    await expect(page.locator(".library-asset-grid [data-testid=asset-credit-badge][data-licence='']")).toHaveCount(count);
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "false");

    await page.getByTestId("library-all-mine").click();
    await expect(page.getByTestId("library-all-mine-confirm").locator("p")).toHaveText(l.confirm(count));
    await page.getByTestId("library-all-mine-cancel").click();
    await expect(page.getByTestId("library-all-mine-confirm")).toHaveCount(0);
    await page.getByTestId("library-all-mine").click();
    await page.getByTestId("library-all-mine-mark").click();
    await expect(page.getByTestId("library-all-mine-done")).toContainText(l.done(count));
    const marked = await credits(page);
    expect(marked[ROOFTOP]).toEqual({ licence: "cc0" });
    expect(Object.values(marked).filter((credit: any) => credit.licence === "own")).toHaveLength(count);
    await expect(chip).toHaveCount(0);
    await expect(page.getByTestId("library-all-mine")).toBeDisabled();
    await expect(page.getByTestId("library-all-mine-none")).toHaveText(l.none);

    await page.getByTestId("library-all-mine-undo").click();
    expect(await credits(page)).toEqual({ [ROOFTOP]: { licence: "cc0" } });
    await expect(chip).toHaveText(l.chip(count));
    await expect(page.getByTestId("library-all-mine-done")).toHaveCount(0);
  });

  test(`asset credits: deleting a used file with a licence, then Undo → the entry is unknown → Remove entry (${lang})`, async ({ page }) => {
    await openLibrary(page, lang);
    await pickCard(page, "backgrounds", ROOFTOP);
    await page.getByTestId("asset-credit").locator("[data-credit-field=licence]").selectOption("cc0");
    const detail = page.getByTestId("library-detail");
    await detail.getByTestId("library-asset-detail").getByRole("button", { name: lang === "ru" ? "Удалить" : "Delete", exact: true }).click();
    await page.getByTestId("delete-anyway").click();
    await expect(page.locator(`.asset-card[data-asset-path="${ROOFTOP}"]`)).toHaveCount(0);
    expect(await credits(page)).toBeNull();

    await page.getByTestId("history-undo").click();
    await expect.poll(() => credits(page)).toEqual({ [ROOFTOP]: { licence: "cc0" } });
    await page.locator(".rail").getByRole("button", { name: l.problems }).click();
    const card = page.getByTestId("problem-card").filter({ has: page.getByTestId("problem-remove-credit") });
    await expect(card).toHaveCount(1);
    await expect(card.getByTestId("problem-fill-credits")).toHaveCount(0);
    await card.getByTestId("problem-remove-credit").click();
    await expect.poll(() => credits(page)).toBeNull();
    await expect(page.getByTestId("problem-remove-credit")).toHaveCount(0);
  });

  test(`asset credits: a font the theme credits shows OFL and the theme line, no licence select (${lang})`, async ({ page }) => {
    await openLibrary(page, lang);
    const font = "assets/fonts/LiberationSerif-Regular.ttf";
    await pickCard(page, "fonts", font);
    await expect(page.locator(`.asset-card[data-asset-path="${font}"] [data-testid=asset-credit-badge]`)).toHaveText("OFL");
    const block = page.getByTestId("asset-credit");
    await expect(page.getByTestId("asset-credit-theme")).toHaveText(l.themeLine);
    await expect(block.locator("select")).toHaveCount(0);
    await page.getByTestId("asset-credit-open-theme").click();
    await expect(page.getByTestId("library-screen")).toHaveCount(0);
  });
}
