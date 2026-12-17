import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page, lang: "en" | "ru" = "en") {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: lang === "ru" ? "Сцены" : "Scenes", exact: true })).toBeVisible();
}

test("R9 map: drag a scene onto another to connect, already-connected notice, undo, and double-click opens it", async ({ page }) => {
  await openDemo(page);
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const source = page.getByTestId("scene-node-hallway");
  const target = page.getByTestId("scene-node-talk");
  await expect(source).toBeVisible();
  await expect(target).toBeVisible();
  const before = await page.locator(".react-flow__edge").count();
  await page.waitForTimeout(400);

  const a = await source.boundingBox();
  const b = await target.boundingBox();
  if (!a || !b) throw new Error("map nodes not visible");
  await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
  await page.mouse.down();
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
  await page.mouse.up();

  await expect.poll(() => page.locator(".react-flow__edge").count()).toBe(before + 1);
  const exitState = (sceneId: string) =>
    page.evaluate((id) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      const scene = store.getState().snapshot.project.scenes[id];
      return { exit: scene.exit, steps: scene.steps };
    }, sceneId);
  expect((await exitState("hallway")).exit).toEqual({ type: "goto", scene: "talk" });
  expect((await exitState("hallway")).steps.some((step: { type: string }) => step.type === "jump")).toBe(false);

  await page.getByTestId("history-undo").click();
  await expect.poll(() => page.locator(".react-flow__edge").count()).toBe(before);
  expect((await exitState("hallway")).exit).toEqual({ type: "end" });

  // Connecting a pair that is already connected adds no duplicate answer.
  const roof = await page.getByTestId("scene-node-rooftop").boundingBox();
  const hall = await page.getByTestId("scene-node-hallway").boundingBox();
  if (!roof || !hall) throw new Error("map nodes not visible");
  await page.mouse.move(roof.x + roof.width / 2, roof.y + roof.height / 2);
  await page.mouse.down();
  await page.mouse.move(hall.x + hall.width / 2, hall.y + hall.height / 2, { steps: 12 });
  await page.mouse.up();
  await expect(page.getByTestId("map-connect-notice")).toContainText("Already connected");
  await expect.poll(() => page.locator(".react-flow__edge").count()).toBe(before);
  expect((await exitState("rooftop")).exit.options).toHaveLength(2);

  await page.getByTestId("scene-node-talk").dblclick();
  await expect(page.locator(".rail").getByRole("button", { name: "Scenes", exact: true })).toHaveClass(/active/);
  await expect(page.getByLabel("Scene title")).toHaveValue("Talking with Anna");
});

test("R9 map: Russian controls and edge labels are translated; minimap readable", async ({ page }) => {
  await openDemo(page, "ru");
  await page.locator(".rail").getByRole("button", { name: "Карта", exact: true }).click();
  await expect(page.getByRole("button", { name: "Увеличить" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Показать всё" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Новая сцена" })).toBeVisible();
  await expect(page.getByLabel("Найти сцену")).toBeVisible();
  await expect(page.getByRole("button", { name: "Граф ветвлений" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Редактор сцен" })).toHaveCount(0);
  await expect(page.getByText(/Слева направо/)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Zoom In" })).toHaveCount(0);
  const label = page.locator(".graph-edge-label").first();
  await expect(label).toHaveAttribute("aria-label", /Связь из/);
  await expect(label).toHaveAttribute("aria-label", /Rooftop|Talking with Anna|Hallway/);
  await expect(label).not.toHaveAttribute("aria-label", /rooftop|talk|hallway/);
  await expect(page.locator(".react-flow__minimap")).toHaveCount(0);
});

test("R9 library: search/filter joins characters and assets without licence clutter", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const search = page.getByLabel("Search characters and assets");
  await expect(search).toBeVisible();
  for (const tab of ["Characters", "Backgrounds", "Pictures", "Music & sounds", "Fonts"]) {
    await expect(page.getByRole("button", { name: tab, exact: true })).toBeVisible();
  }
  await expect(page.getByTestId("library-screen")).toContainText("Анна");
  await expect(page.getByTestId("library-screen")).not.toContainText("game_LICENSE");
  await expect(page.locator(".library-main")).not.toContainText(".png");
  await expect(page.locator(".library-main")).not.toContainText("assets/");

  await search.fill("anna");
  await expect(page.locator(".library-card.character-card").filter({ hasText: "Анна" })).toBeVisible();
  await expect(page.locator(".library-card.character-card").filter({ hasText: "Мира" })).toHaveCount(0);

  await page.getByTestId("library-tab-backgrounds").click();
  await search.fill("bg_rooftop");
  await expect(page.locator(".asset-card").filter({ hasText: "bg rooftop" })).toBeVisible();
  await expect(page.locator(".asset-card").filter({ hasText: "theme panel" })).toHaveCount(0);
  await expect(page.locator(".library-card.character-card")).toHaveCount(0);
  const sizes = await page.locator(".asset-card .asset-size").allTextContents();
  expect(sizes.length).toBeGreaterThan(0);
  expect(sizes.every((text) => /\d/.test(text) && /\b(KB|MB|B)\b/.test(text))).toBe(true);
  await expect(page.locator(".asset-card").first()).not.toContainText("assets/");
  await expect(page.locator(".asset-card").first()).not.toContainText(".png");
});

test("R9 library: renaming a used asset rewrites references and leaves no problems", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Backgrounds", exact: true }).click();
  const card = page.locator(".asset-card").filter({ hasText: "bg rooftop" }).first();
  await card.locator(".asset-card-pick").click();
  const detail = page.getByTestId("library-detail");
  await detail.getByRole("button", { name: "Rename" }).click();
  await expect(detail.locator(".library-detail-rename input")).toHaveValue("bg_rooftop");
  await detail.locator(".library-detail-rename input").fill("bg_rooftop_new");
  await detail.getByRole("button", { name: "OK", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Now called “bg_rooftop_new.png”");
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Can’t undo, but you can rename it back");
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
  // The preview still loads under the new name (mock preview follows the rename).
  const detailImage = page.getByTestId("library-asset-detail").locator("img");
  await expect(detailImage).toHaveCount(1);
  await expect.poll(() => detailImage.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  // The rename persisted its references with the file, so there is nothing left to save.
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
});

test("R9 library: Russian labels, character fields and plain talk hint", async ({ page }) => {
  await openDemo(page, "ru");
  await page.getByRole("button", { name: "Библиотека", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Библиотека", exact: true })).toBeVisible();
  await expect(page.getByLabel("Поиск персонажей и ресурсов")).toBeVisible();
  await page.getByRole("button", { name: "Персонажи", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Анна", exact: true })).toBeVisible();
  await expect(page.getByText(/Анимации речи проигрываются/)).toBeVisible();
  await expect(page.getByLabel("Эмоция для превью")).toBeVisible();
  await expect(page.getByTestId("character-reach-banner")).toContainText("одинаков во всех сценах");
  // A new character has no own name colour: show that plainly.
  await page.getByRole("button", { name: "Импорт", exact: true }).click();
  await page.getByRole("menuitem", { name: "Новый персонаж", exact: true }).click();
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
      const layout = page.locator(".library-layout");
      await expect(layout.getByRole("heading", { name: lang === "ru" ? "Библиотека" : "Library", exact: true })).toBeVisible();
      const overflow = await page.locator(".library-main").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(overflow, `${lang} ${size.width} library grid overflow`).toBeLessThanOrEqual(1);
      const panelWidth = await page.locator(".library-detail-panel").evaluate((el) => el.getBoundingClientRect().width);
      expect(Math.round(panelWidth), `${lang} ${size.width} library narrow panel`).toBe(size.width >= 1440 ? 284 : 260);
      const railWidth = await page.locator(".rail").evaluate((el) => el.getBoundingClientRect().width);
      expect(railWidth, `${lang} ${size.width} rail`).toBe(size.width === 1440 ? 64 : 48);
      await expect(page.locator(".library-main button.primary")).toHaveCount(1);
      for (const tab of lang === "ru"
        ? ["Персонажи", "Фоны", "Картинки", "Музыка и звуки", "Шрифты"]
        : ["Characters", "Backgrounds", "Pictures", "Music & sounds", "Fonts"]) {
        await expect(layout.getByRole("button", { name: tab, exact: true })).toBeVisible();
      }
      await expect(page.locator('[data-testid="v2-strip"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="v2-stage"]')).toHaveCount(0);
      for (const button of await page.locator(".library-filters button").all()) {
        const fits = await button.evaluate((el) => el.scrollWidth <= el.clientWidth + 1);
        expect(fits, `${lang} ${size.width} filter ${await button.innerText()}`).toBe(true);
      }
      await page.getByRole("button", { name: lang === "ru" ? "Сцены" : "Scenes", exact: true }).click();
      await page.locator(".rail").getByRole("button", { name: lang === "ru" ? "Карта" : "Map", exact: true }).click();
      await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
      for (const title of await page.locator(".graph-node-title").all()) {
        const visible = await title.evaluate((el) => {
          const style = getComputedStyle(el);
          return style.webkitLineClamp === "2" || el.scrollHeight <= el.clientHeight + 1;
        });
        expect(visible, `${lang} ${size.width} node title`).toBe(true);
      }
      const mapOverflow = await page.locator(".v2-map-surface").evaluate((el) => el.scrollWidth - el.clientWidth);
      expect(mapOverflow, `${lang} ${size.width} map overflow`).toBeLessThanOrEqual(1);
      await expect(page.locator('[data-testid="v2-panel"]')).toHaveCount(0);
      await expect(page.locator('[data-testid="v2-strip"]')).toHaveCount(0);
      const mapCard = page.getByTestId("map-scene-card");
      await expect(mapCard).toBeVisible();
      await expect(page.getByRole("button", { name: lang === "ru" ? "Увеличить" : "Zoom In" })).toBeVisible();
      const cardBox = await mapCard.boundingBox();
      if (!cardBox) throw new Error("map card has no box");
      for (const node of await page.locator(".react-flow__node").all()) {
        const box = await node.boundingBox();
        if (!box) continue;
        const overlap = box.x < cardBox.x + cardBox.width && box.x + box.width > cardBox.x && box.y < cardBox.y + cardBox.height && box.y + box.height > cardBox.y;
        expect(overlap, `${lang} ${size.width} card covers a scene node`).toBe(false);
      }
      for (const edge of await page.locator(".graph-edge-label").all()) {
        const box = await edge.boundingBox();
        if (!box) continue;
        const overlap = box.x < cardBox.x + cardBox.width && box.x + box.width > cardBox.x && box.y < cardBox.y + cardBox.height && box.y + box.height > cardBox.y;
        expect(overlap, `${lang} ${size.width} card covers an edge label`).toBe(false);
      }
    }
  }
});

test("R9 stress: 16 scenes and 45 assets with long Russian names do not overflow 1280x720", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: "Открыть демо-проект" }).click();
  await expect(page.getByRole("heading", { name: "Сцены", exact: true })).toBeVisible();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any; setState: (v: unknown) => void } }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const project = state.snapshot.project;
    const scenes = { ...project.scenes };
    for (let i = 1; i <= 13; i += 1) {
      scenes[`stress_${i}`] = {
        id: `stress_${i}`,
        title: `Очень длинное название сцены для проверки переноса и отсутствия обрезки ${i}`,
        graph_pos: { x: 0, y: 0 },
        steps: [],
        exit: { type: "end" },
      };
    }
    state.mutateProject((current: any) => ({
      ...current,
      scenes,
      meta: {
        ...current.meta,
        variables: current.meta.variables.map((variable: any) =>
          variable.id === "met_anna" ? { ...variable, name: "Познакомились с Анной в той самой длинной истории" } : variable,
        ),
      },
    }));
    const latest = store.getState();
    const assets = [...latest.snapshot.assets];
    for (let i = 1; i <= 35; i += 1) {
      assets.push({
        path: `assets/images/очень_длинное_название_файла_для_проверки_карточки_${i}.png`,
        kind: "image",
        bytes: 1024 * (i + 1),
      });
    }
    store.setState({ snapshot: { ...latest.snapshot, assets } });
  });
  await page.getByRole("button", { name: "Библиотека", exact: true }).click();
  await page.getByRole("button", { name: "Картинки", exact: true }).click();
  const panelOverflow = await page.locator(".library-main").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(panelOverflow).toBeLessThanOrEqual(1);
  await expect.poll(() => page.locator(".asset-card").count()).toBeGreaterThanOrEqual(40);
  await page.getByRole("button", { name: "Сцены", exact: true }).click();
  await page.locator(".rail").getByRole("button", { name: "Карта", exact: true }).click();
  await expect(page.getByTestId("scene-node-stress_13")).toBeVisible();
  const mapOverflow = await page.locator(".v2-map-surface").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(mapOverflow).toBeLessThanOrEqual(1);
  const card = page.getByTestId("map-scene-card");
  await expect(card).toBeVisible();
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator(".react-flow__minimap")).toBeVisible();
});


test("A2: renaming a used asset saves only the rewritten references; closing without saving stays consistent", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().renameScene("rooftop", "Unsaved Rooftop");
  });
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Backgrounds", exact: true }).click();
  const card = page.locator(".asset-card").filter({ hasText: "bg rooftop" }).first();
  await card.locator(".asset-card-pick").click();
  const detail = page.getByTestId("library-detail");
  await detail.getByRole("button", { name: "Rename" }).click();
  await detail.locator(".library-detail-rename input").fill("bg_night");
  await detail.getByRole("button", { name: "OK", exact: true }).click();
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Now called “bg_night.png”");
  expect(await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    return store.getState().snapshot.project.scenes.rooftop.title;
  })).toBe("Unsaved Rooftop");

  // Close without saving (reopen from disk) — references are consistent, the
  // unsaved scene title was not written.
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    await store.getState().openPath("demo");
  });
  await expect(page.getByRole("heading", { name: "Scenes", exact: true })).toBeVisible();
  const disk = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const snapshot = store.getState().snapshot;
    return {
      title: snapshot.project.scenes.rooftop.title,
      sceneAsset: snapshot.project.scenes.rooftop.steps[0].asset,
      themeBackground: snapshot.theme.title.background,
      assets: snapshot.assets.map((asset: { path: string }) => asset.path),
      issues: snapshot.issues.length,
    };
  });
  expect(disk.title).toBe("Rooftop");
  expect(disk.sceneAsset).toBe("assets/images/bg_night.png");
  expect(disk.themeBackground).toBe("assets/images/bg_night.png");
  expect(disk.assets).toContain("assets/images/bg_night.png");
  expect(disk.assets).not.toContain("assets/images/bg_rooftop.png");
  expect(disk.issues).toBe(0);
});

test("A3: rename field takes the name without extension and appends the original extension", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Backgrounds", exact: true }).click();
  const card = page.locator(".asset-card").filter({ hasText: "bg rooftop" }).first();
  await card.locator(".asset-card-pick").click();
  const detail = page.getByTestId("library-detail");
  await detail.getByRole("button", { name: "Rename" }).click();
  const input = detail.locator(".library-detail-rename input");
  await expect(input).toHaveValue("bg_rooftop");
  await input.fill("bg_night");
  await detail.getByRole("button", { name: "OK", exact: true }).click();
  const state = await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    const snapshot = store.getState().snapshot;
    return {
      assets: snapshot.assets.map((asset: { path: string }) => asset.path),
      sceneAsset: snapshot.project.scenes.rooftop.steps[0].asset,
      themeBackground: snapshot.theme.title.background,
      issues: snapshot.issues.length,
    };
  });
  expect(state.assets).toContain("assets/images/bg_night.png");
  expect(state.sceneAsset).toBe("assets/images/bg_night.png");
  expect(state.themeBackground).toBe("assets/images/bg_night.png");
  expect(state.issues).toBe(0);
});
