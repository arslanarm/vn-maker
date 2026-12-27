import { expect, test, type Page } from "@playwright/test";

// #8sbzhrvb: small editor fixes. The screen names on the strip, the three tabs
// of Screens, text sizes, the title background's group, the scene settings,
// whole figures in thumbnails, the new project form, the help line and Undo
// for letters that moved from the stage to the panel.

type Step = { id: string; type: string; text?: string };
type State = {
  sceneId: string;
  snapshot: { project: { scenes: Record<string, { steps: Step[] }> } };
  mutateProject(f: (project: never) => unknown): void;
  setVisualSelectedId(id: string | null): void;
  undo(): void;
  redo(): void;
};
type Store = { getState(): State };
type StoreWindow = { __VN_EDITOR_STORE__?: Store };

const TEXT = {
  en: {
    open: "Open demo project", screens: "Screens", project: "Project", library: "Library", title: "Title", settings: "Settings", game: "In-game",
    look: "Look", transitions: "Scene transitions", characters: "Characters",
    help: "Hover or focus a control for help.",
  },
  ru: {
    open: "Открыть демо-проект", screens: "Экраны", project: "Проект", library: "Библиотека", title: "Титул", settings: "Настройки", game: "В игре",
    look: "Вид", transitions: "Переходы сцены", characters: "Персонажи",
    help: "Наведите на настройку, чтобы увидеть подсказку.",
  },
} as const;

async function start(page: Page, lang: "en" | "ru") {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
}

async function openDemo(page: Page, lang: "en" | "ru") {
  await start(page, lang);
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as StoreWindow).__VN_EDITOR_STORE__?.getState().sceneId));
}

const rail = (page: Page, name: string) => page.locator(".rail").getByRole("button", { name, exact: true }).click();
const fontSize = (selector: string) => (page: Page) => page.locator(selector).first().evaluate((node) => parseFloat(getComputedStyle(node).fontSize));

for (const lang of ["en", "ru"] as const) {
  const words = TEXT[lang];

  test(`${lang}: the title field has the focus when the new project form opens`, async ({ page }) => {
    await start(page, lang);
    await page.getByTestId("welcome-new-empty").click();
    await expect(page.getByTestId("welcome-title")).toBeFocused();
    await page.keyboard.type("Rain");
    await expect(page.getByTestId("welcome-title")).toHaveValue("Rain");
  });

  test(`${lang}: Design, Content and Styles keep one row of the same three tabs`, async ({ page }) => {
    await openDemo(page, lang);
    await rail(page, words.screens);
    const tabs = page.locator(".v2-design-top .view-toggle button");
    const boxes = () => tabs.evaluateAll((all) => all.map((node) => {
      const box = node.getBoundingClientRect();
      return [box.left, box.top, box.width, box.height].map(Math.round);
    }));
    await expect(tabs).toHaveCount(3);
    const design = await boxes();
    const panel = (await page.locator(".v2-panel").first().boundingBox())!;
    expect(design[2][0] + design[2][2] - design[0][0]).toBeGreaterThan(panel.width - 24);
    for (const index of [1, 2]) {
      await tabs.nth(index).click();
      await expect(tabs.nth(index)).toHaveClass("active");
      expect(await boxes()).toEqual(design);
    }
  });

  test(`${lang}: a screen's card shows its name and no inner id`, async ({ page }) => {
    await openDemo(page, lang);
    await rail(page, words.screens);
    for (const [id, name] of [["title", words.title], ["settings", words.settings], ["game", words.game]] as const) {
      await expect(page.getByTestId(`strip-card-${id}`)).toHaveText(name);
    }
  });

  test(`${lang}: the title background's settings are its look, and the help line is short`, async ({ page }) => {
    await openDemo(page, lang);
    await rail(page, words.screens);
    await page.evaluate(() => (window as unknown as Required<StoreWindow>).__VN_EDITOR_STORE__.getState().setVisualSelectedId("title.background"));
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector).toHaveAttribute("data-owner", "title.background");
    await expect(inspector.locator("h4")).toHaveText([words.look]);
    await expect(inspector.locator("footer")).toContainText(words.help);
  });

  test(`${lang}: scene settings follow the scene list, their heading fits on one line`, async ({ page }) => {
    await openDemo(page, lang);
    const summary = page.getByTestId("scene-transitions").locator("summary");
    await expect(summary).toHaveText(words.transitions);
    const fit = await summary.evaluate((node) => ({ height: node.getBoundingClientRect().height, over: node.scrollWidth - node.clientWidth }));
    expect(fit.height).toBeLessThan(24);
    expect(fit.over).toBeLessThanOrEqual(0);
    const list = (await page.locator(".scene-list li").last().boundingBox())!;
    const name = (await page.locator(".scene-title").boundingBox())!;
    expect(name.y - (list.y + list.height)).toBeLessThanOrEqual(9);
  });

  test(`${lang}: Project uses the text sizes of the other inspectors`, async ({ page }) => {
    await openDemo(page, lang);
    await rail(page, words.project);
    await expect(page.locator(".project-screen")).toBeVisible();
    for (const selector of [".project-grid .form label", ".project-grid .form input", ".project-grid .form .muted", ".project-screen .small"]) {
      expect(await fontSize(selector)(page), selector).toBe(12);
    }
  });

  test(`${lang}: the new expression's picture has the label size of its neighbours`, async ({ page }) => {
    await openDemo(page, lang);
    await rail(page, words.library);
    await page.getByTestId("add-expression-toggle").click();
    expect(await fontSize(".add-expression .asset-picker-field > span")(page)).toBeLessThanOrEqual(12);
  });

  test(`${lang}: thumbnails on the shelf and in the picture picker show whole figures`, async ({ page }) => {
    await openDemo(page, lang);
    const fit = (selector: string) => page.locator(selector).first().evaluate((node) => getComputedStyle(node).objectFit);
    expect(await fit(".shelf-tiles img")).toBe("contain");
    await page.getByTestId("stage-shelf").getByRole("radio", { name: words.characters }).click();
    expect(await fit(".shelf-tiles img")).toBe("contain");
    expect(await page.locator(".shelf-tiles img").first().evaluate((node) => getComputedStyle(node).objectPosition)).toBe("50% 0%");
    await rail(page, words.library);
    await page.getByTestId("add-expression-toggle").click();
    await page.locator(".add-expression .asset-picker-field button").first().click();
    expect(await fit(".asset-picker-tile img.asset-thumb")).toBe("contain");
  });
}

test("the MOCK badge reads the same in both languages", async ({ page }) => {
  await openDemo(page, "ru");
  await expect(page.locator(".v2-shell header").getByText("mock", { exact: true })).toBeVisible();
});

test("the mock's title buttons stand clear of the line above them, and cover a line they reach", async ({ page }) => {
  await openDemo(page, "en");
  await rail(page, "Screens");
  const line = page.frameLocator('iframe[title="player-preview"]').locator("#mock-title-divider");
  await expect(line).toBeAttached();
  expect(await line.evaluate((node) => {
    const buttons = document.querySelector("[data-mock-title-buttons]")!;
    return Boolean(node.compareDocumentPosition(buttons) & Node.DOCUMENT_POSITION_FOLLOWING);
  })).toBe(true);
  const top = await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-title-button="new_game"]').evaluate((node) => node.getBoundingClientRect().top);
  expect(top).toBeGreaterThan(await line.evaluate((node) => node.getBoundingClientRect().bottom));
});
