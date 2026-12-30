import { expect, test, type Page } from "@playwright/test";

// The top bar in windows up to 900 px wide: names are cut, Help, Undo and Redo
// are icons, and nothing lies over anything else (#avz8qbzy).

const TEXT = {
  en: { open: "Open demo project", sections: ["Scenes", "Map", "Screens", "Library", "Project", "Problems"], help: "Help", undo: "Undo", redo: "Redo", save: "Save", saving: "Saving", export: "Export" },
  ru: { open: "Открыть демо-проект", sections: ["Сцены", "Карта", "Экраны", "Библиотека", "Проект", "Проблемы"], help: "Справка", undo: "Отменить", redo: "Повторить", save: "Сохранить", saving: "Сохран", export: "Экспорт" },
} as const;
type Locale = keyof typeof TEXT;
type Win = { __VN_EDITOR_STORE__: { getState: () => any; setState: (state: object) => void } };
const LONG_SCENE = "The scene where everybody finally meets at the old station after the rain";
const LONG_PROJECT = "A very long name of a visual novel that no top bar could ever show whole";

async function openDemo(page: Page, locale: Locale, size: { width: number; height: number }) {
  await page.setViewportSize(size);
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.locator(".v2-shell .topbar")).toBeVisible();
}

const longNames = (page: Page, names = [LONG_SCENE, LONG_PROJECT]) => page.evaluate(([scene, title]) => {
  const { sceneId, mutateProject } = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
  mutateProject((project: any) => ({
    ...project,
    meta: { ...project.meta, title },
    scenes: { ...project.scenes, [sceneId]: { ...project.scenes[sceneId], title: scene } },
  }));
}, names);

/** What is wrong with the bar: parts that overlap, leave the window or are covered. */
const barFaults = (page: Page) => page.evaluate(() => {
  const bar = document.querySelector(".v2-shell .topbar")!;
  const parts = [...bar.querySelectorAll<HTMLElement>("strong, .dirty, .badge, select, button")]
    .filter((part) => !part.closest(".help-menu") && !part.matches("button strong"))
    .map((part) => ({ name: part.dataset.testid ?? (part.textContent!.trim().slice(0, 20) || part.className), part, box: part.getBoundingClientRect() }));
  const edge = bar.getBoundingClientRect();
  const faults: string[] = [];
  if (parts.length < 9) faults.push(`only ${parts.length} parts`);
  parts.forEach(({ name, part, box }, index) => {
    if (box.width < 12 || box.height < 8) faults.push(`${name} is ${box.width}×${box.height}`);
    if (box.left < 0 || box.right > innerWidth || box.top < edge.top || box.bottom > edge.bottom) faults.push(`${name} leaves the bar`);
    if (part.tagName === "BUTTON" && part.scrollWidth > part.clientWidth) faults.push(`${name} cuts its text`);
    if (!part.contains(document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2))) faults.push(`${name} is covered`);
    for (const other of parts.slice(index + 1)) {
      if (box.left < other.box.right - 0.1 && other.box.left < box.right - 0.1) faults.push(`${name} overlaps ${other.name}`);
    }
  });
  if ([...bar.querySelectorAll(".actions"), bar].some((part) => part.scrollWidth > part.clientWidth)) faults.push("the bar scrolls");
  // A name is cut only when there is no room left, the scene's after the novel's.
  const cut = (selector: string) => { const name = bar.querySelector(selector)!; return name.scrollWidth > name.clientWidth; };
  const [title, scene, help] = ["strong", ".v2-scene-switch", ".help-menu-wrap"].map((selector) => bar.querySelector(selector)!.getBoundingClientRect());
  if ((cut("strong") || cut(".v2-scene-name")) && help.left - scene.right > 5) faults.push(`a name is cut beside ${help.left - scene.right} px of room`);
  if (cut(".v2-scene-name") && title.width > 91) faults.push(`the scene's name is cut, the novel's has ${title.width} px`);
  return faults;
});

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];
  for (const size of [{ width: 683, height: 768 }, { width: 900, height: 800 }]) {
    const at = `at ${size.width}×${size.height} (${locale})`;

    test(`nothing in the top bar overlaps, in any section ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      const select = page.locator(".v2-scene-switch select");
      const everySection = async (state: string) => {
        for (const name of text.sections) {
          const button = page.locator(".rail").getByRole("button", { name, exact: true });
          await button.click();
          await expect(button).toHaveClass(/active/);
          expect(await barFaults(page), `${name}, ${state}`).toEqual([]);
        }
      };
      await everySection("as opened");
      // The novel's name gives way to the scene's: at 900 px that one is whole.
      await longNames(page, ["The scene at the old station", LONG_PROJECT]);
      await expect(page.locator(".v2-scene-name")).toHaveText("The scene at the old station");
      expect(await barFaults(page), "a long novel's name").toEqual([]);
      const cut = (selector: string) => page.locator(selector).evaluate((name) => name.scrollWidth > name.clientWidth);
      expect(await cut(".topbar strong")).toBe(true);
      if (size.width === 900) expect(await cut(".v2-scene-name")).toBe(false);
      await longNames(page);
      await expect(page.locator(".topbar .dirty")).toBeVisible();
      await everySection("long names, unsaved");
      // The scene's name is cut with "…"; the full names are in the tooltips.
      const shown = page.locator(".v2-scene-name");
      await expect(shown).toHaveText(LONG_SCENE);
      expect(await shown.evaluate((part) => part.scrollWidth > part.clientWidth && getComputedStyle(part).textOverflow)).toBe("ellipsis");
      const [over, under] = [(await shown.boundingBox())!, (await select.boundingBox())!];
      expect(over.x).toBeGreaterThanOrEqual(under.x);
      expect(over.x + over.width).toBeLessThanOrEqual(under.x + under.width);
      await expect(select).toHaveAttribute("title", LONG_SCENE);
      await expect(page.getByTestId("project-title")).toHaveAttribute("title", LONG_PROJECT);

      const save = page.locator(".topbar button.primary");
      await expect(save).toHaveText(text.save);
      await expect(page.locator(".topbar .actions > button").last()).toHaveText(text.export);
      // While it saves the button says so, in a longer word.
      await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.setState({ saving: true }));
      await expect(save).toContainText(text.saving);
      expect(await barFaults(page), "saving").toEqual([]);
    });

    test(`Help, Undo and Redo are icons with a name and a tooltip ${at}`, async ({ page }) => {
      await openDemo(page, locale, size);
      const undo = page.getByTestId("history-undo");
      const icons = [[page.getByTestId("help-button"), text.help], [undo, text.undo], [page.getByTestId("history-redo"), text.redo]] as const;
      for (const [button, name] of icons) {
        await expect(button).toHaveAccessibleName(name);
        await expect(button).toHaveAttribute("title", new RegExp(`^${name}`));
        await expect(button.locator("span")).toBeHidden();
        await expect.poll(() => button.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeTruthy();
      }
      const opacity = () => undo.evaluate((button) => Number(getComputedStyle(button).opacity));
      await expect(undo).toBeDisabled();
      expect(await opacity()).toBeLessThan(0.5);
      await longNames(page);
      await expect(undo).toBeEnabled();
      expect(await opacity()).toBe(1);

      await page.locator(".v2-scene-switch select").focus();
      for (const button of [icons[0][0], page.locator(".topbar .language-switch"), undo]) {
        await page.keyboard.press("Tab");
        await expect(button).toBeFocused();
        expect(await button.evaluate((part) => { const style = getComputedStyle(part); return `${style.outlineStyle} ${style.outlineWidth}`; })).toBe("solid 2px");
      }

      await icons[0][0].click();
      const menu = (await page.getByTestId("help-menu").boundingBox())!;
      expect(menu.x).toBeGreaterThanOrEqual(0);
      expect(menu.x + menu.width).toBeLessThanOrEqual(size.width);
    });
  }

  test(`wider than 900 px the buttons keep their words (${locale})`, async ({ page }) => {
    await openDemo(page, locale, { width: 901, height: 800 });
    for (const [id, name] of [["help-button", text.help], ["history-undo", text.undo], ["history-redo", text.redo]]) {
      await expect(page.getByTestId(id).locator("span")).toBeVisible();
      await expect(page.getByTestId(id)).toHaveText(name);
      await expect(page.getByTestId(id).locator("img")).toBeHidden();
    }
  });

  for (const width of [901, 1280, 1920]) {
    test(`the novel's name takes the free room of the bar at ${width} px, and only that (${locale})`, async ({ page }) => {
      await openDemo(page, locale, { width, height: 800 });
      const bar = () => page.evaluate(() => {
        const box = (selector: string) => document.querySelector(`.v2-shell .topbar ${selector}`)!.getBoundingClientRect();
        const name = document.querySelector(".v2-shell .topbar strong")!;
        const buttons = [...document.querySelectorAll(".v2-shell .topbar .actions > *")].map((part) => part.getBoundingClientRect());
        const [title, arrow, menu, scene] = [box("strong"), box(".project-menu-button svg"), box(".project-menu-button"), box(".v2-scene-switch")];
        return {
          cut: name.scrollWidth > name.clientWidth, title: title.width, scene: scene.width, room: buttons[0].left - scene.right,
          arrowWhole: arrow.width >= 8 && arrow.left >= title.right && arrow.right <= menu.right,
          inOrder: menu.right <= scene.left && scene.right <= buttons[0].left && buttons.every((button, index) => index === 0 || buttons[index - 1].right <= button.left),
          right: Math.max(...buttons.map((button) => button.right)),
        };
      });
      await longNames(page, ["Start", "Ваша первая новелла"]);
      await expect(page.locator(".topbar .dirty")).toBeVisible();
      const short = await bar();
      expect(short).toMatchObject({ arrowWhole: true, inOrder: true });
      if (width >= 1280) expect(short.cut).toBe(false);
      await longNames(page, ["Start", `${LONG_PROJECT}, `.repeat(4)]);
      await expect.poll(async () => (await bar()).cut).toBe(true);
      const long = await bar();
      expect(long).toMatchObject({ arrowWhole: true, inOrder: true, right: short.right });
      expect(long.room).toBeLessThanOrEqual(7);
      expect(long.title).toBeGreaterThanOrEqual(90);
      // The scene's list gives way only after the name.
      expect(long.scene).toBeCloseTo(short.scene, 0);
      await expect(page.locator(".topbar button.primary")).toBeInViewport({ ratio: 1 });
      await expect(page.locator(".topbar .actions > button").last()).toBeInViewport({ ratio: 1 });
    });
  }
}
