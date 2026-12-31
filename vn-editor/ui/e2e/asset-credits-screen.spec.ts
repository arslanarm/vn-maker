// In-game asset authors page (#mia5mqx3): the "Show who made the files" switch in
// the Credits inspector, the page in the Screens preview, its words in All
// settings, and the empty-state hint.
import { expect, test, type Page } from "./test";

const L = {
  en: {
    open: "Open demo project",
    library: "Library",
    screens: "Screens",
    toggle: "Show who made the files",
    hint: "Adds a page at the end of the credits: who made the pictures, sounds and fonts",
    empty: "Nothing to show yet: no file has an author. Add one in the Library.",
    search: "authors",
    title: "Авторы файлов",
    other: "Другие лицензии",
  },
  ru: {
    open: "Открыть демо-проект",
    library: "Библиотека",
    screens: "Экраны",
    toggle: "Показывать, кто сделал файлы",
    hint: "В конце титров появится страница: кто сделал картинки, звуки и шрифты",
    empty: "Пока пусто: ни у одного файла не указан автор. Укажите его в Библиотеке.",
    search: "авторы",
    title: "Авторы материалов",
    other: "Другие лицензии",
  },
} as const;

const ROOFTOP = "assets/images/bg_rooftop.png";
const HALLWAY = "assets/images/bg_hallway.png";

const store = (page: Page) =>
  page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return {
      on: state.snapshot.theme?.extras?.credits?.asset_credits === true,
      strings: { asset_credits: state.snapshot.theme?.strings?.headings?.asset_credits, other_licences: state.snapshot.theme?.strings?.headings?.other_licences },
    };
  });

async function openScreensCredits(page: Page, lang: keyof typeof L) {
  await page.getByRole("button", { name: L[lang].screens, exact: true }).click();
  await page.getByTestId("strip-card-extras").click();
  await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    state.setVisualSelectedId("extras.credits.main");
  });
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "extras.credits.main");
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("src", /screen=extras&tab=credits/);
}

async function credit(page: Page, path: string, fields: Record<string, string>) {
  await page.getByTestId("library-tab-backgrounds").click();
  await page.locator(`.asset-card[data-asset-path="${path}"] .asset-card-pick`).click();
  const block = page.getByTestId("asset-credit");
  await block.locator("[data-credit-field=licence]").selectOption(fields.licence);
  for (const [field, value] of Object.entries(fields)) {
    if (field === "licence") continue;
    await block.locator(`[data-credit-field=${field}]`).fill(value);
  }
}

for (const lang of ["en", "ru"] as const) {
  const l = L[lang];

  test(`asset authors page: switch on, the Credits preview lists the authors (${lang})`, async ({ page }) => {
    await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
    await page.goto("/");
    await page.getByRole("button", { name: l.open }).click();
    await openScreensCredits(page, lang);

    const inspector = page.getByTestId("v2-inspector");
    const toggle = inspector.getByTestId("inspector-setting-extras.credits.asset_credits");
    await expect(toggle).toContainText(l.toggle);
    await expect(toggle.getByRole("switch")).toHaveAttribute("aria-checked", "false");
    const frame = page.frameLocator('iframe[title="player-preview"]');

    // On with nothing credited yet: the hint says so, the preview has no page.
    const setFonts = (fonts: object) => page.evaluate((next) => {
      const editor = (window as any).__VN_EDITOR_STORE__.getState();
      const own = editor.snapshot.theme.fonts;
      editor.updateTheme({ ...editor.snapshot.theme, fonts: next });
      return own;
    }, fonts);
    const fonts = await setFonts({});
    await toggle.getByRole("switch").click();
    await expect.poll(async () => (await store(page)).on).toBe(true);
    await expect(inspector.getByTestId("asset-credits-empty")).toHaveText(l.empty);
    await expect(frame.getByTestId("mock-asset-credits")).toHaveCount(0);

    // The theme's own font is named by what its licence says (#9efjegsa).
    await setFonts(fonts);
    await expect(inspector.getByTestId("asset-credits-empty")).toHaveCount(0);
    await expect(frame.locator(".mock-asset-credit-line")).toHaveText([/^LiberationSerif Regular — .*Red Hat/]);

    // CC BY with an author, an "Other" licence with its terms, a CC0 file.
    await page.getByRole("button", { name: l.library, exact: true }).click();
    await credit(page, ROOFTOP, { licence: "cc_by", author: "Jane Doe", source: "https://example.org/rooftop" });
    await credit(page, HALLWAY, { licence: "other", author: "Kim", licence_text: "Free for this game" });

    // All settings finds the switch and the page words by "authors"; the ru
    // words come from the theme strings edited there.
    await openScreensCredits(page, lang);
    await page.getByTestId("open-all-settings").click();
    await page.getByTestId("all-settings-search").fill(l.search);
    const all = page.getByTestId("v2-all-settings");
    await expect(all.getByTestId("all-setting-extras.credits.asset_credits")).toContainText(l.hint);
    await expect(all.getByTestId("all-setting-strings.headings.asset_credits")).toBeVisible();
    if (lang === "ru") {
      const title = all.getByTestId("all-setting-strings.headings.asset_credits").locator("input");
      await title.fill(l.title);
      await title.press("Tab");
      const other = all.getByTestId("all-setting-strings.headings.other_licences").locator("input");
      await other.fill(l.other);
      await other.press("Tab");
      await expect.poll(async () => (await store(page)).strings).toEqual({ asset_credits: l.title, other_licences: l.other });
    }
    await page.getByTestId("close-all-settings").click();

    await openScreensCredits(page, lang);
    await expect(page.getByTestId("v2-inspector").getByTestId("asset-credits-empty")).toHaveCount(0);
    const shown = frame.getByTestId("mock-asset-credits");
    await expect(shown).toBeVisible();
    await expect(shown.locator("h3")).toHaveText(l.title);
    await expect(shown).toContainText("CC BY 4.0");
    await expect(shown).toContainText(l.other);
    await expect(shown.locator(".mock-asset-credit-line")).toHaveText([
      "bg rooftop — Jane Doe — https://example.org/rooftop",
      /^LiberationSerif Regular — .*Red Hat, Inc\.$/,
      "bg hallway — Kim — Free for this game",
    ]);

    // Off again: the page goes.
    await page.getByTestId("v2-inspector").getByTestId("inspector-setting-extras.credits.asset_credits").getByRole("switch").click();
    await expect.poll(async () => (await store(page)).on).toBe(false);
    await expect(frame.getByTestId("mock-asset-credits")).toHaveCount(0);
  });
}
