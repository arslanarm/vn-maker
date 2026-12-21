import { expect, test, type Page } from "@playwright/test";

// #fqrtuzj5: a selected list item stands out from its group, each menu
// screen's heading word comes first, and Help «Назад» edits its word.

const TEXT = {
  en: { demo: "Open demo project", screens: "Screens" },
  ru: { demo: "Открыть демо-проект", screens: "Экраны" },
} as const;

const frame = (page: Page) => page.locator('iframe[title="player-preview"]');
const player = (page: Page) => page.frameLocator('iframe[title="player-preview"]');

async function openScreens(page: Page, lang: "en" | "ru") {
  await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), lang);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[lang].demo }).click();
  await page.getByRole("button", { name: TEXT[lang].screens, exact: true }).click();
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

async function showScreen(page: Page, screen: string) {
  await page.getByTestId(`strip-card-${screen}`).click();
  await expect(frame(page)).toHaveAttribute("src", new RegExp(`screen=${screen}(&|$)`));
  await expect(frame(page)).toHaveAttribute("data-preview-ready", "1");
  await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

/** Clicks a drawn node of the mock once the overlay names it under the pointer. */
async function clickDrawn(page: Page, selector: string, id: string, selectedId = id) {
  const node = player(page).locator(selector).first();
  await expect(async () => {
    const box = (await node.boundingBox())!;
    // From outside first: a pointer already there sends no move.
    await page.mouse.move(1, 1);
    await page.mouse.move(box.x + box.width * 0.5, box.y + box.height * 0.5);
    await expect(page.getByTestId("visual-outline-hover")).toHaveAttribute("data-visual-element-id", id, { timeout: 1000 });
  }).toPass();
  const box = (await node.boundingBox())!;
  await page.mouse.click(box.x + box.width * 0.5, box.y + box.height * 0.5);
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", selectedId);
}

async function selectId(page: Page, id: string | null) {
  await page.evaluate((value) => {
    (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { setVisualSelectedId: (id: string | null) => void } } })
      .__VN_EDITOR_STORE__.getState().setVisualSelectedId(value);
  }, id);
}

type Look = { style: string; width: string; color: string; fill: string };
async function look(page: Page, testId: string): Promise<Look> {
  return page.getByTestId(testId).evaluate((node) => {
    const css = getComputedStyle(node);
    return { style: css.borderTopStyle, width: css.borderTopWidth, color: css.borderTopColor, fill: css.backgroundColor };
  });
}

async function here(page: Page): Promise<string> {
  return page.evaluate(() => {
    const probe = document.createElement("div");
    probe.style.color = "var(--v2-here)";
    document.querySelector(".v2-shell")!.appendChild(probe);
    const value = getComputedStyle(probe).color;
    probe.remove();
    return value;
  });
}

function expectItemLook(item: Look, hereColor: string) {
  expect(item.style).toBe("solid");
  expect(item.width).toBe("1px");
  expect(item.color).toBe(hereColor);
  // A light fill of the same colour: its channels with a small alpha.
  const rgb = hereColor.match(/\d+/g)!.slice(0, 3).map(Number);
  // `color-mix` computes to `color(srgb r g b / a)` with 0..1 channels.
  const srgb = item.fill.startsWith("color(srgb");
  const fill = item.fill.replace(/^color\(srgb/, "").match(/[\d.]+/g)!.map(Number);
  expect(fill.slice(0, 3).map((value) => Math.round(srgb ? value * 255 : value))).toEqual(rgb);
  expect(fill[3]).toBeGreaterThan(0.05);
  expect(fill[3]).toBeLessThan(0.2);
}

const firstSettingPath = (page: Page, prefix: string) =>
  page.getByTestId("v2-inspector").evaluate(
    (inspector, start) =>
      Array.from(inspector.querySelectorAll<HTMLElement>("[data-setting-path]"))
        .map((node) => node.dataset.settingPath ?? "")
        .find((path) => path.startsWith(start)) ?? null,
    prefix,
  );

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: the selected help row and tab differ from their group frame`, async ({ page }) => {
    await openScreens(page, lang);
    await showScreen(page, "help");
    const hereColor = await here(page);

    await clickDrawn(page, '[data-mock-help="rows"] [data-mock-item]', "help.rows");
    await expect(page.getByTestId("visual-outline-row")).toBeVisible();
    const row = await look(page, "visual-outline-row");
    const group = await look(page, "visual-outline-selected");
    expectItemLook(row, hereColor);
    expect(group).not.toEqual(row);

    await clickDrawn(page, '[data-mock-help="tabs"] [data-mock-item]', "help.tabs");
    await expect(page.getByTestId("visual-outline-tab")).toBeVisible();
    const tab = await look(page, "visual-outline-tab");
    expectItemLook(tab, hereColor);
    expect(await look(page, "visual-outline-selected")).not.toEqual(tab);
  });

  test(`${lang}: the selected quick-menu button differs from the bar's frame`, async ({ page }) => {
    await openScreens(page, lang);
    await showScreen(page, "game");
    const hereColor = await here(page);
    await clickDrawn(page, '[data-mock-quick-button="save"]', "game.quick.button.save");
    const button = await look(page, "visual-outline-selected");
    expectItemLook(button, hereColor);
    const bar = await look(page, "visual-parent-frame");
    expect(bar.style).toBe("dashed");
    expect(bar).not.toEqual(button);
  });

  test(`${lang}: each menu screen lists its own heading word first`, async ({ page }) => {
    await openScreens(page, lang);
    const own: Record<string, string> = {
      pause: "strings.headings.pause",
      save: "strings.headings.save_game",
      load: "strings.headings.load_game",
      settings: "strings.headings.settings",
      backlog: "strings.headings.backlog",
    };
    for (const [screen, path] of Object.entries(own)) {
      await showScreen(page, screen);
      // The heading is one element on every menu screen: the selection made
      // on the previous screen stays, a click on the first one selects it.
      await expect(page.getByTestId("visual-overlay")).toHaveAttribute("data-visual-supported", "1");
      const kept = await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { visualSelectedId: string | null } } }).__VN_EDITOR_STORE__.getState().visualSelectedId);
      if (kept !== "menus.heading") await clickDrawn(page, '[data-mock-el="menus.heading"]', "menus.heading");
      await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "menus.heading");
      await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "menus.heading");
      await expect.poll(() => firstSettingPath(page, "strings.headings.")).toBe(path);
    }
  });

  test(`${lang}: Help Back edits its word first`, async ({ page }) => {
    await openScreens(page, lang);
    await showScreen(page, "help");
    // The mock still lays the undrawn hint over «Назад» (#7x5f9aki), so pick it by id.
    await selectId(page, "help.back");
    await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "help.back");
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "help.back");
    await expect.poll(() => firstSettingPath(page, "")).toBe("strings.menu.back");
  });

  test(`${lang}: an empty button word shows the player's default word in grey`, async ({ page }) => {
    await openScreens(page, lang);
    const theme = () =>
      page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { snapshot: { theme: any } } } }).__VN_EDITOR_STORE__.getState().snapshot.theme);
    const field = (path: string) =>
      page.getByTestId("v2-inspector").locator(`[data-setting-path="${path}"] input`).first();

    // A title button without its own label: the menu word of its action.
    await showScreen(page, "title");
    await clickDrawn(page, '[data-mock-title-button="continue"]', "title.button.continue");
    const title = await theme();
    const continueButton = title.title.buttons.find((button: { action: string }) => button.action === "continue");
    expect(continueButton.label ?? null).toBeNull();
    const titleField = field("title.buttons[].label");
    await expect(titleField).toHaveValue("");
    await expect(titleField).toHaveAttribute("placeholder", title.strings.menu.continue);

    // A quick-menu button: the quick word of its action.
    await showScreen(page, "game");
    await clickDrawn(page, '[data-mock-quick-button="auto"]', "game.quick.button.auto");
    const quickField = field("quick_bar.buttons[].label");
    await expect(quickField).toBeVisible();
    const words = (await theme()).strings.quick;
    await expect(quickField).toHaveAttribute("placeholder", words.auto);
    // Emptying the word leaves the default word in grey.
    await quickField.fill("");
    await expect(quickField).toHaveValue("");
    await expect(quickField).toHaveAttribute("placeholder", words.auto);
    const grey = await quickField.evaluate((node) => getComputedStyle(node, "::placeholder").color);
    const ink = await quickField.evaluate((node) => getComputedStyle(node).color);
    expect(grey).not.toBe(ink);

    // Help «Назад»: the built-in word.
    await showScreen(page, "help");
    await selectId(page, "help.back");
    await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "help.back");
    await expect(field("strings.menu.back")).toHaveAttribute("placeholder", /\S/);
  });
}
