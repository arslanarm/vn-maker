import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page, lang: "en" | "ru" = "en") {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: lang === "ru" ? "Сцены" : "Scenes", exact: true })).toBeVisible();
}

test("R9 map: drag a scene onto another to connect, undo, and double-click opens it", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Branching graph" }).click();
  const source = page.getByTestId("scene-node-rooftop");
  const target = page.getByTestId("scene-node-hallway");
  await expect(source).toBeVisible();
  await expect(target).toBeVisible();
  const before = await page.locator(".react-flow__edge").count();

  const a = await source.boundingBox();
  const b = await target.boundingBox();
  if (!a || !b) throw new Error("map nodes not visible");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();

  await expect.poll(() => page.locator(".react-flow__edge").count()).toBe(before + 1);
  const state = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      const project = store.getState().snapshot.project;
      return project.scenes.rooftop.steps.map((step: { type: string; to?: string }) =>
        step.type === "jump" ? step.to : null,
      ).filter(Boolean) as string[];
    });
  expect(await state()).toContain("hallway");

  await page.getByTestId("history-undo").click();
  await expect.poll(() => page.locator(".react-flow__edge").count()).toBe(before);
  expect(await state()).not.toContain("hallway");

  await page.getByTestId("scene-node-talk").dblclick();
  await expect(page.getByRole("button", { name: "Scene editor" })).toHaveClass(/active/);
  await expect(page.getByLabel("Scene title")).toHaveValue("Talking with Anna");
});

test("R9 map: Russian controls and edge labels are translated; minimap readable", async ({ page }) => {
  await openDemo(page, "ru");
  await page.getByRole("button", { name: "Граф ветвлений" }).click();
  await expect(page.getByRole("button", { name: "Увеличить" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Показать всё" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom In" })).toHaveCount(0);
  const label = page.locator(".graph-edge-label").first();
  await expect(label).toHaveAttribute("aria-label", /Связь из/);
  await expect(page.locator(".react-flow__minimap")).toBeVisible();
});

test("R9 library: search/filter joins characters and assets without licence clutter", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const search = page.getByLabel("Search characters and assets");
  await expect(search).toBeVisible();
  await expect(page.getByTestId("library-screen")).toContainText("Анна");
  await expect(page.getByTestId("library-screen")).toContainText("bg_rooftop.png");
  await expect(page.getByTestId("library-screen")).not.toContainText("game_LICENSE.txt");
  await expect(page.getByTestId("library-screen")).not.toContainText("assets/images/bg_rooftop.png");

  await search.fill("anna");
  await expect(page.locator(".library-card.character-card").filter({ hasText: "Анна" })).toBeVisible();
  await expect(page.locator(".library-card.asset-card").filter({ hasText: "theme_panel.png" })).toHaveCount(0);
  await search.fill("bg_rooftop");
  await expect(page.locator(".library-card.asset-card").filter({ hasText: "bg_rooftop.png" })).toBeVisible();
  await expect(page.locator(".library-card.character-card")).toHaveCount(0);

  await page.getByRole("button", { name: "Assets", exact: true }).click();
  const sizes = await page.locator(".asset-card .asset-size").allTextContents();
  expect(sizes.length).toBeGreaterThan(0);
  expect(sizes.every((text) => /\d/.test(text) && /\b(KB|MB|B)\b/.test(text))).toBe(true);
  await expect(page.locator(".asset-card").first()).not.toContainText("assets/");
});

test("R9 library: renaming a used asset rewrites references and leaves no problems", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Assets", exact: true }).click();
  const card = page.locator(".asset-card").filter({ hasText: "bg_rooftop.png" }).first();
  await card.getByRole("button", { name: "Rename" }).click();
  await card.locator("input").fill("bg_rooftop_new.png");
  await card.getByRole("button", { name: "OK", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Renamed to “bg_rooftop_new.png”");
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("can’t be undone");
  const result = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const snapshot = store.getState().snapshot;
    return {
      sceneAsset: snapshot.project.scenes.rooftop.steps[0].asset,
      themeBackground: snapshot.theme.title.background,
      assets: snapshot.assets.map((asset: { path: string }) => asset.path),
    };
  });
  expect(result.sceneAsset).toBe("assets/images/bg_rooftop_new.png");
  expect(result.themeBackground).toBe("assets/images/bg_rooftop_new.png");
  expect(result.assets).toContain("assets/images/bg_rooftop_new.png");
  expect(result.assets).not.toContain("assets/images/bg_rooftop.png");
  await expect.poll(() => page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.issues.length;
  })).toBe(0);
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Saved");
});

test("R9 library: Russian labels, character fields and plain talk hint", async ({ page }) => {
  await openDemo(page, "ru");
  await page.getByRole("button", { name: "Библиотека", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Библиотека", exact: true })).toBeVisible();
  await expect(page.getByLabel("Поиск персонажей и ресурсов")).toBeVisible();
  await page.getByRole("button", { name: "Персонажи", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Анна", exact: true })).toBeVisible();
  await expect(page.getByText("ID", { exact: true })).toBeVisible();
  await expect(page.getByText(/Анимации речи проигрываются/)).toBeVisible();
  await expect(page.getByLabel("Экспрессия для превью")).toBeVisible();
  // A new character has no own name colour: show that plainly.
  await page.getByRole("button", { name: "Добавить", exact: true }).click();
  await expect(page.getByText("Используется цвет темы")).toBeVisible();
  await expect(page.getByRole("button", { name: "Свой цвет", exact: true })).toBeVisible();
});

test("R9 layout: 1440x900 and 1280x720 en/ru have no cut-off controls or page overflow", async ({ page }) => {
  for (const lang of ["en", "ru"] as const) {
    for (const size of [{ width: 1440, height: 900 }, { width: 1280, height: 720 }]) {
      await page.setViewportSize(size);
      await page.goto("/");
      if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
      await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
      await page.getByRole("button", { name: lang === "ru" ? "Библиотека" : "Library", exact: true }).click();
      const panel = page.locator('[data-testid="v2-panel"] .content');
      await expect(panel.getByRole("heading", { name: lang === "ru" ? "Библиотека" : "Library", exact: true })).toBeVisible();
      const overflow = await panel.evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `${lang} ${size.width} library panel overflow`).toBeLessThanOrEqual(1);
      for (const button of await page.locator(".library-filters button").all()) {
        const fits = await button.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
        expect(fits, `${lang} ${size.width} filter ${await button.innerText()}`).toBe(true);
      }
      await page.getByRole("button", { name: lang === "ru" ? "Сцены" : "Scenes", exact: true }).click();
      await page.getByRole("button", { name: lang === "ru" ? "Граф ветвлений" : "Branching graph" }).click();
      await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
      for (const title of await page.locator(".graph-node-title").all()) {
        const visible = await title.evaluate((el) => {
          const style = getComputedStyle(el);
          return style.webkitLineClamp === "2" || el.scrollHeight <= el.clientHeight + 1;
        });
        expect(visible, `${lang} ${size.width} node title`).toBe(true);
      }
      const mapOverflow = await page.locator(".v2-graph-window").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(mapOverflow, `${lang} ${size.width} map overflow`).toBeLessThanOrEqual(1);
      await expect(page.getByRole("button", { name: lang === "ru" ? "Увеличить" : "Zoom In" })).toBeVisible();
    }
  }
});
