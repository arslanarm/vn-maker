import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page, lang: "en" | "ru" = "en") {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: lang === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: lang === "ru" ? "Сцены" : "Scenes", exact: true })).toBeVisible();
}

const mapTransform = (page: Page) =>
  page.locator(".react-flow__viewport").evaluate((element) => getComputedStyle(element).transform);

/** Wait until the map has fitted itself and stopped moving: the viewport has left its initial
 * identity transform (and `from`, when a new fit is expected), every scene is measured, and
 * nothing moves for several frames in a row. */
async function mapSettled(page: Page, from?: string) {
  const settled = () =>
    page.evaluate(async (previous) => {
      const read = () => {
        const viewport = document.querySelector(".react-flow__viewport");
        const nodes = [...document.querySelectorAll<HTMLElement>(".react-flow__node")];
        if (!viewport || nodes.length === 0) return null;
        const transform = getComputedStyle(viewport).transform;
        if (new DOMMatrix(transform).isIdentity || transform === previous) return null;
        if (nodes.some((node) => getComputedStyle(node).visibility !== "visible")) return null;
        return [transform, ...nodes.map((node) => node.style.transform)].join("|");
      };
      const first = read();
      if (first === null) return false;
      for (let frame = 0; frame < 5; frame += 1) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        if (read() !== first) return false;
      }
      return true;
    }, from ?? null);
  // Not waitForFunction: it does not await an async predicate, so it would pass at once.
  await expect.poll(settled).toBe(true);
}

test("R9 map: drag a scene onto another to connect, already-connected notice, undo, and double-click opens it", async ({ page }) => {
  await openDemo(page);
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const source = page.getByTestId("scene-node-hallway");
  const target = page.getByTestId("scene-node-talk");
  await expect(source).toBeVisible();
  await expect(target).toBeVisible();
  const before = await page.locator(".react-flow__edge").count();
  await mapSettled(page);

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
  // Undo puts the dragged card back where it was before the next drag starts.
  await mapSettled(page);
  await expect.poll(() => source.boundingBox()).toEqual(a);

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

test("map: dragging a scene right after Undo keeps every arrow drawn", async ({ page }) => {
  await openDemo(page);
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await mapSettled(page);
  const edges = page.locator(".react-flow__edge");
  const total = await edges.count();
  expect(total).toBeGreaterThan(0);
  const drag = async (id: string, dy: number) => {
    const box = await page.getByTestId(`scene-node-${id}`).boundingBox();
    if (!box) throw new Error(`${id} not visible`);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2 + dy, { steps: 8 });
    await page.mouse.up();
  };
  const positionOf = (id: string) =>
    page.evaluate((scene) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return store.getState().snapshot.project.scenes[scene].graph_pos;
    }, id);

  const start = await positionOf("hallway");
  await drag("hallway", 150);
  await expect.poll(() => positionOf("hallway")).not.toEqual(start);
  await mapSettled(page);

  // Record every DOM change from here on: no card may be hidden for re-measuring and no arrow
  // may be removed, not even for one frame. That gap is what used to lose the arrows.
  await page.evaluate(() => {
    const seen = { hidden: 0, removed: 0 };
    (window as unknown as { __mapGaps: typeof seen }).__mapGaps = seen;
    new MutationObserver((records) => {
      for (const record of records) {
        const target = record.target as HTMLElement;
        if (record.type === "attributes" && target.matches(".react-flow__node") && target.style.visibility === "hidden") seen.hidden += 1;
        for (const node of record.removedNodes) {
          if (node instanceof Element && (node.matches(".react-flow__edge") || node.querySelector(".react-flow__edge"))) seen.removed += 1;
        }
      }
    }).observe(document.querySelector(".react-flow")!, { subtree: true, childList: true, attributes: true, attributeFilter: ["style"] });
  });

  // No wait between Undo and the press: this is the race.
  const rooftop = await positionOf("rooftop");
  await page.evaluate(() =>
    (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().undo(),
  );
  await drag("rooftop", 150);
  await expect.poll(() => positionOf("rooftop")).not.toEqual(rooftop);
  expect(await positionOf("hallway")).toEqual(start);
  await mapSettled(page);
  await expect(edges).toHaveCount(total);
  expect(await page.evaluate(() => (window as unknown as { __mapGaps: unknown }).__mapGaps)).toEqual({ hidden: 0, removed: 0 });
});

test("map: a card dropped on a scene that cannot be connected goes back to its place", async ({ page }) => {
  await openDemo(page);
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const project = () =>
    page.evaluate(() => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
      return JSON.stringify(store.getState().snapshot.project);
    });
  const dropOn = async (from: string, to: string) => {
    const a = await page.getByTestId(`scene-node-${from}`).boundingBox();
    const b = await page.getByTestId(`scene-node-${to}`).boundingBox();
    if (!a || !b) throw new Error("map nodes not visible");
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps: 12 });
    await page.mouse.up();
  };
  await mapSettled(page);
  const before = await project();
  const rooftop = page.getByTestId("scene-node-rooftop");
  const home = await rooftop.boundingBox();

  // Already connected.
  await dropOn("rooftop", "hallway");
  await expect(page.getByTestId("map-connect-notice")).toContainText("Already connected");
  await expect.poll(() => rooftop.boundingBox()).toEqual(home);
  expect(await project()).toBe(before);

  // A branch exit cannot be connected by dragging.
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((current: any) => ({
      ...current,
      scenes: {
        ...current.scenes,
        hallway: { ...current.scenes.hallway, exit: { type: "branch", cases: [], default: "talk" } },
      },
    }));
  });
  await mapSettled(page);
  const branched = await project();
  const hallway = page.getByTestId("scene-node-hallway");
  const hallwayHome = await hallway.boundingBox();
  await dropOn("hallway", "rooftop");
  await expect(page.getByTestId("map-connect-notice")).toContainText("Hallway");
  await expect.poll(() => hallway.boundingBox()).toEqual(hallwayHome);
  expect(await project()).toBe(branched);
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
  await expect(page.getByTestId("map-scene-card")).toContainText("Say hello / 好的 — уйти");
  const label = page.locator(".graph-edge-label").first();
  await expect(label).toHaveAttribute("aria-label", /Связь из/);
  await expect(label).toHaveAttribute("aria-label", /Rooftop|Talking with Anna|Hallway/);
  await expect(label).not.toHaveAttribute("aria-label", /rooftop|talk|hallway/);
  await expect(page.locator(".react-flow__minimap")).toHaveCount(0);
});

test("R9 map: edge labels stay below scene cards with old tight spacing", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openDemo(page);
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((project: any) => ({
      ...project,
      scenes: {
        ...project.scenes,
        talk: { ...project.scenes.talk, graph_pos: { x: 320, y: 0 } },
        hallway: { ...project.scenes.hallway, graph_pos: { x: 640, y: 0 } },
      },
    }));
  });
  await expect(page.getByTestId("scene-node-talk")).toBeVisible();
  await mapSettled(page);
  const stacking = await page.evaluate(() => {
    const labels = document.querySelector(".react-flow__edgelabel-renderer") as HTMLElement;
    const nodes = document.querySelector(".react-flow__nodes") as HTMLElement;
    return {
      labelZ: Number(getComputedStyle(labels).zIndex),
      nodeZ: Number(getComputedStyle(nodes).zIndex),
      stolen: (() => {
        for (const label of Array.from(document.querySelectorAll(".graph-edge-label"))) {
          const lr = label.getBoundingClientRect();
          for (const node of Array.from(document.querySelectorAll(".react-flow__node"))) {
            const nr = node.getBoundingClientRect();
            const left = Math.max(lr.left, nr.left);
            const right = Math.min(lr.right, nr.right);
            const top = Math.max(lr.top, nr.top);
            const bottom = Math.min(lr.bottom, nr.bottom);
            if (right > left + 2 && bottom > top + 2) {
              const hit = document.elementFromPoint((left + right) / 2, (top + bottom) / 2);
              if (hit?.closest(".graph-edge-label")) return true;
            }
          }
        }
        return false;
      })(),
    };
  });
  expect(stacking.labelZ).toBeLessThan(stacking.nodeZ);
  expect(stacking.stolen).toBe(false);
  await page.getByTestId("scene-node-talk").click();
  await expect(page.getByTestId("map-scene-card")).toContainText("Talking with Anna");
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
  await expect(page.locator(".library-card.character-card").filter({ hasText: "Анна" })).toContainText("2 expressions, 3 scenes");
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
  await expect(page.locator(".notice[role=\"status\"]")).toContainText("Now called “bg_rooftop_new.png”; 2 places updated.");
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

test("R9 library: character pictures show the whole sprite at 1280x720", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openDemo(page, "ru");
  await page.locator(".rail").getByRole("button", { name: "Библиотека", exact: true }).click();
  await page.locator(".library-card.character-card").first().click();

  // The sprite is 200x400: each picture must lie inside its frame and keep its proportions.
  for (const frame of [".character-card .library-picture", ".emotion-thumb"]) {
    const image = page.locator(`${frame} img`).first();
    await expect.poll(() => image.evaluate((el: HTMLImageElement) => el.naturalHeight)).toBe(400);
    const fit = await image.evaluate((el: HTMLImageElement, selector) => {
      const picture = el.getBoundingClientRect();
      const box = el.closest(selector)!.getBoundingClientRect();
      return { overflow: Math.max(picture.bottom - box.bottom, box.top - picture.top), fit: getComputedStyle(el).objectFit };
    }, frame.split(" ").pop()!);
    expect(fit.overflow).toBeLessThanOrEqual(0.5);
    expect(fit.fit).toBe("contain");
  }

  // The large preview is fully visible without scrolling the panel.
  const preview = page.locator("img.sprite-preview");
  await expect(preview).toHaveCSS("object-fit", "contain");
  await expect(preview).toBeInViewport({ ratio: 1 });
});

test("R9 library: Russian labels, character fields and plain talk hint", async ({ page }) => {
  await openDemo(page, "ru");
  await page.getByRole("button", { name: "Библиотека", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Библиотека", exact: true })).toBeVisible();
  await expect(page.getByLabel("Поиск персонажей и ресурсов")).toBeVisible();
  await page.getByRole("button", { name: "Персонажи", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Анна", exact: true })).toBeVisible();
  await expect(page.locator(".library-card.character-card").first()).toContainText("2 эмоции, 3 сцены");
  await expect(page.getByLabel("Эмоция для превью")).toBeVisible();
  await expect(page.locator(".add-expression")).toHaveCount(0);
  await page.getByTestId("emotion-neutral").click();
  const talk = page.getByLabel("Анимация речи для neutral");
  await expect(talk).toHaveAttribute("title", /Анимации речи проигрываются/);
  await expect(page.locator('[data-testid="emotion-neutral"] .emotion-thumb')).toHaveCSS("height", "112px");
  await expect(page.locator('[data-testid="emotion-neutral"] .emotion-thumb img')).toHaveCSS("object-fit", "contain");
  await page.getByTestId("emotion-neutral").click();
  await expect(page.getByTestId("character-reach-banner")).toContainText("одинаков во всех сценах");
  // A new character has no own name colour: show that plainly.
  await page.getByRole("button", { name: "Импорт", exact: true }).click();
  await page.getByRole("menuitem", { name: "Новый персонаж", exact: true }).click();
  const unset = page.getByText("Используется цвет темы");
  await expect(unset).toBeVisible();
  const unsetBox = await unset.boundingBox();
  const detailBox = await page.getByTestId("library-detail").boundingBox();
  if (!unsetBox || !detailBox) throw new Error("name colour unset box missing");
  expect(unsetBox.x + unsetBox.width, "name colour hint stays inside the panel").toBeLessThanOrEqual(detailBox.x + detailBox.width + 1);
  const unsetSize = await unset.evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(unsetSize).toBeLessThanOrEqual(12);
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
      await expect(page.locator(".library-import-button")).toHaveCSS("background-color", "rgb(240, 239, 236)");
      const spriteBg = await page.locator(".sprite-preview").first().evaluate((el) => getComputedStyle(el).backgroundImage);
      expect(spriteBg).not.toContain("conic-gradient");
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
      const sceneBoxes = (await Promise.all((await page.locator(".react-flow__node").all()).map((node) => node.boundingBox()))).filter((box): box is NonNullable<typeof box> => Boolean(box));
      for (const edge of await page.locator(".graph-edge-label").all()) {
        const box = await edge.boundingBox();
        if (!box) continue;
        const overlap = box.x < cardBox.x + cardBox.width && box.x + box.width > cardBox.x && box.y < cardBox.y + cardBox.height && box.y + box.height > cardBox.y;
        expect(overlap, `${lang} ${size.width} card covers an edge label`).toBe(false);
        for (const nodeBox of sceneBoxes) {
          const onScene = box.x < nodeBox.x + nodeBox.width && box.x + box.width > nodeBox.x && box.y < nodeBox.y + nodeBox.height && box.y + box.height > nodeBox.y;
          expect(onScene, `${lang} ${size.width} edge label lies on a scene card`).toBe(false);
        }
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
    for (let i = 1; i <= 16; i += 1) {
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
  await expect(page.getByTestId("scene-node-stress_16")).toBeVisible();
  const mapOverflow = await page.locator(".v2-map-surface").evaluate((el) => el.scrollWidth - el.clientWidth);
  expect(mapOverflow).toBeLessThanOrEqual(1);
  const card = page.getByTestId("map-scene-card");
  await expect(card).toBeVisible();
  expect(await card.evaluate((el) => el.scrollWidth - el.clientWidth)).toBeLessThanOrEqual(1);
  await expect(page.locator(".react-flow__minimap")).toBeVisible();

  // Fit all 19 scenes: neither nodes nor any visible edge label lies under the scene card.
  await mapSettled(page);
  const beforeFit = await mapTransform(page);
  await page.getByRole("button", { name: "Показать всё" }).click();
  await mapSettled(page, beforeFit);
  const cardBox = await card.boundingBox();
  if (!cardBox) throw new Error("scene card missing");
  const overlaps = (box: { x: number; y: number; width: number; height: number }) =>
    box.x < cardBox.x + cardBox.width && box.x + box.width > cardBox.x && box.y < cardBox.y + cardBox.height && box.y + box.height > cardBox.y;
  for (const node of await page.locator(".react-flow__node").all()) {
    const box = await node.boundingBox();
    if (box) expect(overlaps(box), "card covers a scene in the 19-scene map").toBe(false);
  }
  const nodeBoxes: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (const node of await page.locator(".react-flow__node").all()) {
    const box = await node.boundingBox();
    if (box) nodeBoxes.push(box);
  }
  const labelBoxes: Array<{ x: number; y: number; width: number; height: number }> = [];
  for (const label of await page.locator(".graph-edge-label").all()) {
    const box = await label.boundingBox();
    if (!box) continue;
    labelBoxes.push(box);
    expect(overlaps(box), "card covers an edge label in the 19-scene map").toBe(false);
  }
  for (const label of labelBoxes) {
    for (const node of nodeBoxes) {
      const hit = label.x < node.x + node.width && label.x + label.width > node.x && label.y < node.y + node.height && label.y + label.height > node.y;
      expect(hit, "edge label lies on a scene card in the 19-scene map").toBe(false);
    }
  }

  // Clicking the middle of the card keeps its own scene selected (no label steals the click).
  const title = card.locator(".map-scene-card-head strong");
  await title.click();
  await expect(page.getByTestId("scene-node-rooftop")).toHaveClass(/selected/);
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(1);

  // A long scene title is ellipsized and leaves the close button inside the card.
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().selectScene("stress_16");
  });
  await expect(card.getByRole("button", { name: "Закрыть" })).toBeVisible();
  const longCard = await card.boundingBox();
  const closeBox = await card.getByRole("button", { name: "Закрыть" }).boundingBox();
  const longTitle = await title.boundingBox();
  if (!longCard || !closeBox || !longTitle) throw new Error("long title card boxes missing");
  expect(closeBox.x + closeBox.width).toBeLessThanOrEqual(longCard.x + longCard.width + 1);
  expect(longTitle.x + longTitle.width).toBeLessThanOrEqual(closeBox.x + 1);
  expect(await title.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
});

test("R9 map: New scene fits above zoom controls, errors sit below the toolbar, missing scenes have no id", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  await openDemo(page, "ru");
  await page.locator(".rail").getByRole("button", { name: "Карта", exact: true }).click();
  await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
  await mapSettled(page);

  // Error strip must not cover the map toolbar.
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { setState: (value: unknown) => void } }).__VN_EDITOR_STORE__;
    store.setState({ error: "Ошибка проверки карты", errorAction: null });
  });
  const toolbarBox = await page.getByTestId("map-toolbar").boundingBox();
  const errorBox = await page.locator(".v2-banners .error").boundingBox();
  if (!toolbarBox || !errorBox) throw new Error("toolbar or error strip missing");
  expect(errorBox.y).toBeGreaterThanOrEqual(toolbarBox.y + toolbarBox.height - 1);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { setState: (value: unknown) => void } }).__VN_EDITOR_STORE__;
    store.setState({ error: null, errorAction: null });
  });

  // New scene is fully inside the map and clear of the bottom-left zoom controls.
  const beforeNewScene = await mapTransform(page);
  await page.getByRole("button", { name: "Новая сцена", exact: true }).click();
  await expect(page.getByTestId("scene-node-scene_1")).toBeVisible();
  await mapSettled(page, beforeNewScene);
  const nodeBox = await page.getByTestId("scene-node-scene_1").boundingBox();
  const mapBox = await page.locator(".graph-view").boundingBox();
  const controlsBox = await page.locator(".graph-controls").boundingBox();
  if (!nodeBox || !mapBox || !controlsBox) throw new Error("new scene boxes missing");
  expect(nodeBox.y).toBeGreaterThanOrEqual(mapBox.y);
  expect(nodeBox.y + nodeBox.height).toBeLessThanOrEqual(mapBox.y + mapBox.height);
  expect(nodeBox.x).toBeGreaterThanOrEqual(mapBox.x);
  expect(nodeBox.x + nodeBox.width).toBeLessThanOrEqual(mapBox.x + mapBox.width);
  const hitsControls = nodeBox.x < controlsBox.x + controlsBox.width && nodeBox.x + nodeBox.width > controlsBox.x && nodeBox.y < controlsBox.y + controlsBox.height && nodeBox.y + nodeBox.height > controlsBox.y;
  expect(hitsControls, "new scene overlaps zoom controls").toBe(false);
  await expect(page.getByTestId("map-scene-card")).toContainText("Новая сцена");

  // A missing target is labelled "Нет сцены" without exposing its id.
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().setExit("hallway", { type: "goto", scene: "ghost_target" });
  });
  await expect(page.locator(".graph-node-title").filter({ hasText: "Нет сцены" })).toHaveCount(1);
  await expect(page.locator(".graph-node-title")).not.toContainText(["ghost_target"]);
  await expect(page.locator(".graph-edge-label")).not.toContainText(["ghost_target"]);
});


test("R9 library: empty search points to tabs with matches; Import menu closes on Esc/outside; new items open their tab", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Library", exact: true }).click();
  const importButton = page.locator(".library-import-button");

  // Import menu closes on Escape and on a click outside.
  await importButton.click();
  const menu = page.getByTestId("library-import-menu");
  await expect(menu).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await importButton.click();
  await expect(menu).toBeVisible();
  await page.locator(".library-main h2").click();
  await expect(menu).toHaveCount(0);

  // On Characters, a query for backgrounds says Nothing found and links to Backgrounds: 2.
  await page.getByRole("button", { name: "Characters", exact: true }).click();
  await page.getByLabel("Search characters and assets").fill("bg");
  const empty = page.getByTestId("library-empty");
  await expect(empty).toContainText("Nothing found");
  await expect(empty).not.toContainText("Import files");
  const link = empty.getByRole("button", { name: "Backgrounds: 2" });
  await expect(link).toBeVisible();
  await link.click();
  await expect(page.getByRole("button", { name: "Backgrounds", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator(".asset-card").filter({ hasText: "bg rooftop" })).toBeVisible();
  await page.getByLabel("Search characters and assets").fill("");

  // New character from another tab opens Characters and selects it.
  await page.getByRole("button", { name: "Fonts", exact: true }).click();
  await importButton.click();
  await page.getByRole("menuitem", { name: "New character", exact: true }).click();
  await expect(page.getByRole("button", { name: "Characters", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "New character", exact: true })).toBeVisible();

  // Importing a never-used image from Backgrounds opens Pictures and selects it.
  await page.getByRole("button", { name: "Backgrounds", exact: true }).click();
  await importButton.click();
  await page.getByRole("menuitem", { name: "Import files…", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Import assets" });
  await dialog.getByLabel("Files").setInputFiles({
    name: "fresh_hall.png",
    mimeType: "image/png",
    buffer: Buffer.from("89504e470d0a1a0a", "hex"),
  });
  await dialog.getByRole("button", { name: "Import", exact: true }).click();
  await dialog.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("button", { name: "Pictures", exact: true })).toHaveAttribute("aria-pressed", "true");
  const activeCard = page.locator(".asset-card.active");
  await expect(activeCard).toContainText("fresh hall");
  await expect(page.getByTestId("library-asset-detail")).toContainText("fresh hall");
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
