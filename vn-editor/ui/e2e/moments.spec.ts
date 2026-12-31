import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page, lang: "en" | "ru" = "en") {
  await page.goto("/");
  await page.getByTestId("language-switch").selectOption(lang);
  await page.getByRole("button", { name: lang === "en" ? "Open demo project" : "Открыть демо-проект" }).click();
  await expect(page.getByTestId("strip-moments")).toBeVisible();
}

async function sceneSteps(page: Page) {
  return page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.project.scenes[s.sceneId].steps.length;
  });
}

test("moments strip: cards, Page Up/Down, every-step switch keeps selection, en/ru", async ({ page }) => {
  await openDemo(page);
  const moments = page.locator('[data-testid^="moment-"]').filter({ has: page.locator(".v2-moment-pic") });
  await expect(moments.first()).toBeVisible();
  const count = await moments.count();
  expect(count).toBeGreaterThan(1);
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await expect(page.getByTestId("moment-strip")).toContainText("Show every step");
  await expect(page.getByTestId("moment-strip")).toContainText("The answers decide:");

  await page.keyboard.press("PageDown");
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
  await page.keyboard.press("PageUp");
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await page.keyboard.press("PageDown");

  await page.getByTestId("strip-mode-toggle").click();
  await expect(page.getByTestId("strip-steps")).toBeVisible();
  const activeStep = await page.locator(".v2-strip-card.active").getAttribute("data-testid");
  expect(activeStep).toMatch(/^strip-step-\d+$/);
  const idx = Number(activeStep!.split("-").pop());
  await page.getByTestId("strip-mode-toggle").click();
  const activeMoment = await page.locator(".v2-moment-card.active").getAttribute("data-testid");
  expect(activeMoment).not.toBeNull();
  expect(Number(activeMoment!.split("-").pop())).toBeGreaterThanOrEqual(0);
  expect(idx).toBeGreaterThan(0);

  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("strip-mode-toggle")).toHaveText("Показать все шаги");
  await expect(page.getByTestId("moment-strip")).toContainText("Решают ответы:");
});

test("add between moments inserts a step at the boundary and one undo removes it", async ({ page }) => {
  await openDemo(page);
  const before = await sceneSteps(page);
  await page.getByTestId("moment-0").hover();
  await page.getByTestId("moment-add-1").click();
  await expect(page.getByTestId("moment-add-menu")).toBeVisible();
  await expect(page.getByTestId("moment-add-menu")).toContainText("The player clicks through");
  await expect(page.getByTestId("moment-add-menu")).toContainText("On the picture");
  await page.getByTestId("moment-add-type-background").click();
  await expect.poll(() => sceneSteps(page)).toBe(before + 1);
  await expect(page.getByTestId("moment-add-menu")).toHaveCount(0);
  await expect(page.getByTestId("history-undo")).toBeEnabled();
  await page.getByTestId("history-undo").click();
  await expect.poll(() => sceneSteps(page)).toBe(before);
});

test("where-next opens its scene and scenes start in story order, without ids", async ({ page }) => {
  await openDemo(page);
  const firstNext = page.locator('[data-testid^="moment-next-"]').first();
  if (await firstNext.count()) {
    const target = (await firstNext.getAttribute("data-testid"))!.replace("moment-next-", "");
    await firstNext.click();
    await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().sceneId)).toBe(target);
  }
  const startTitle = await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.snapshot.project.scenes[s.snapshot.project.meta.start_scene].title;
  });
  const options = await page.locator(".v2-scene-switch select option").allTextContents();
  expect(options[0]).toBe(startTitle);
  const railOptions = await page.locator(".scene-list button.scene").allTextContents();
  expect(railOptions[0]).toContain(startTitle);
  await expect(page.locator(".scene-list button.scene .muted")).toHaveCount(0);
});

test("selected moment survives switching sections and back", async ({ page }) => {
  await openDemo(page);
  await page.getByTestId("moment-1").click();
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
  const rail = page.locator(".rail");
  await rail.getByRole("button", { name: "Library" }).click();
  await expect(page.getByRole("heading", { name: "Library", exact: true })).toBeVisible();
  await rail.getByRole("button", { name: "Scenes" }).click();
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
  await rail.getByRole("button", { name: "Project" }).click();
  await rail.getByRole("button", { name: "Scenes" }).click();
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
});

test("many moments stay in one scrollable row, Page Down scrolls the active card into view, and exit choice is a moment", async ({ page }) => {
  await openDemo(page);
  // R8: the chips sit over the card as their own buttons, in the card's column.
  await expect(page.locator(".v2-moment-col").last()).toContainText("2 ways");
  const cards = page.locator(".v2-moment-card");
  const before = await cards.count();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project: any) => {
      const scene = project.scenes[store.sceneId];
      const extra = Array.from({ length: 10 }, (_, i) => ({ id: `extra_${i}`, type: "line", text: `Extra line ${i}` }));
      return { ...project, scenes: { ...project.scenes, [scene.id]: { ...scene, steps: [...scene.steps, ...extra] } } };
    });
  });
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(cards).toHaveCount(before + 10);
  for (let i = 0; i < 14; i += 1) await page.keyboard.press("PageDown");
  await expect(cards.last()).toHaveClass(/active/);
  const nextVisible = () => page.evaluate(() => {
    const strip = document.querySelector(".v2-strip")!.getBoundingClientRect();
    const next = document.querySelector('[data-testid^="moment-next-"]');
    if (!next) return true;
    const r = next.getBoundingClientRect();
    return r.left >= strip.left - 1 && r.right <= strip.right + 1 && r.top >= strip.top && r.bottom <= strip.bottom;
  });
  await expect.poll(nextVisible).toBe(true);
  const musicVisible = () => page.evaluate(() => {
    const strip = document.querySelector(".v2-strip")!.getBoundingClientRect();
    const label = document.querySelector(".v2-music-label");
    if (!label) return false;
    const r = label.getBoundingClientRect();
    return r.left >= strip.left - 1 && r.right <= strip.right + 1 && r.width > 20;
  });
  await expect.poll(musicVisible).toBe(true);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.keyboard.press("PageUp");
  await page.keyboard.press("PageDown");
  const scroller = page.getByTestId("strip-moments");
  const active = page.locator(".v2-moment-card.active");
  await expect(active).toBeVisible();
  const fits = () => page.evaluate(() => {
    const c = document.querySelector('[data-testid="strip-moments"]')!.getBoundingClientRect();
    const a = document.querySelector(".v2-moment-card.active")!.getBoundingClientRect();
    return a.left >= c.left - 1 && a.right <= c.right + 1;
  });
  await expect.poll(fits).toBe(true);
  const rows = await page.evaluate(() => {
    const cards = [...document.querySelectorAll(".v2-moment-card")].map((el) => Math.round(el.getBoundingClientRect().top));
    return new Set(cards).size;
  });
  expect(rows).toBe(1);
  await expect(scroller).toBeVisible();
  await page.getByTestId("strip-mode-toggle").click();
  const stepFits = await page.evaluate(() => {
    const c = document.querySelector(".v2-strip-cards")!.getBoundingClientRect();
    const a = document.querySelector(".v2-strip-card.active")!.getBoundingClientRect();
    return a.left >= c.left - 1 && a.right <= c.right + 1;
  });
  expect(stepFits).toBe(true);
  const toggleFixed = await page.evaluate(() => {
    const strip = document.querySelector(".v2-strip")!.getBoundingClientRect();
    const toggle = document.querySelector('[data-testid="strip-mode-toggle"]')!.getBoundingClientRect();
    return Math.abs(toggle.right - (strip.right - 8)) < 3 && toggle.left >= strip.left;
  });
  expect(toggleFixed).toBe(true);
  const nextFits = await page.evaluate(() => {
    const strip = document.querySelector(".v2-strip")!.getBoundingClientRect();
    const next = document.querySelector('[data-testid^="moment-next-"]');
    if (!next) return true;
    const r = next.getBoundingClientRect();
    return r.left >= strip.left - 1 && r.right <= strip.right + 1;
  });
  expect(nextFits).toBe(true);
});

test("exit choice after a line is its own card; Page Down reaches it and adding a line adds a card; 1280 strip fits", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((project: any) => {
      const scene = project.scenes[store.sceneId];
      return { ...project, scenes: { ...project.scenes, [scene.id]: {
        ...scene,
        steps: [
          { id: "l1", type: "line", text: "First" },
          { id: "l2", type: "line", text: "Second" },
        ],
        exit: { type: "choice", options: [{ text: "One", target: "hallway" }, { text: "Two", target: "talk" }] },
      } } };
    });
  });
  await page.setViewportSize({ width: 1280, height: 720 });
  const cards = page.locator(".v2-moment-card");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(2)).toContainText("Choice");
  await expect(page.getByTestId("moment-col-2")).toContainText("2 ways");
  await page.getByTestId("moment-1").click();
  await page.keyboard.press("PageDown");
  await expect(page.getByTestId("moment-2")).toHaveClass(/active/);
  await page.keyboard.press("PageUp");
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);

  const fit = () => page.evaluate(() => {
    const strip = document.querySelector(".v2-strip")!.getBoundingClientRect();
    const cards = [...document.querySelectorAll(".v2-moment-card, .v2-new-moment")].map((e) => e.getBoundingClientRect());
    const toggle = document.querySelector('[data-testid="strip-mode-toggle"]')!.getBoundingClientRect();
    const aspects = document.querySelector(".step-preview-aspects")!.getBoundingClientRect();
    return {
      cardsInside: cards.every((c) => c.bottom <= strip.bottom - 2 && c.top >= strip.top - 1),
      toggleAtRight: Math.abs(toggle.right - (strip.right - 8)) < 3,
      toggleClear: toggle.left >= aspects.right - 1,
    };
  });
  await expect.poll(fit).toEqual({ cardsInside: true, toggleAtRight: true, toggleClear: true });

  await page.locator(".v2-new-moment").click();
  await page.getByTestId("moment-add-type-line").click();
  await expect(cards).toHaveCount(4);
  await expect(page.locator(".v2-moment-col").last()).toContainText("2 ways");
  await page.getByTestId("history-undo").click();
  await expect(cards).toHaveCount(3);
});

test("add menu keyboard, outside close, caption insertion, and focus return", async ({ page }) => {
  await openDemo(page);
  const before = await sceneSteps(page);
  await page.locator(".v2-new-moment").click();
  const menu = page.getByTestId("moment-add-menu");
  await expect(menu).toBeVisible();
  await expect(menu.locator("button").first()).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.locator("button").nth(1)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page.locator(".v2-new-moment")).toBeFocused();

  await page.locator(".v2-new-moment").click();
  await page.mouse.click(400, 300);
  await expect(menu).toHaveCount(0);

  await page.locator(".v2-new-moment").click();
  await page.getByTestId("moment-add-type-caption").click();
  await expect.poll(() => sceneSteps(page)).toBe(before + 1);
  const caption = await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const step = s.snapshot.project.scenes[s.sceneId].steps.at(-1);
    return { type: step.type, presentation: step.presentation };
  });
  expect(caption).toEqual({ type: "line", presentation: "caption" });
  await page.getByTestId("history-undo").click();
  await expect.poll(() => sceneSteps(page)).toBe(before);
});

test("exit-choice selection resets when switching scenes (next button and top-bar switcher)", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((project: any) => {
      const make = (id: string, text: string) => ({
        ...project.scenes[id],
        steps: [{ id: "l1", type: "line", text }],
        exit: { type: "choice", options: [{ text: "A", target: "hallway" }, { text: "B", target: "talk" }] },
      });
      return { ...project, scenes: { ...project.scenes, rooftop: make("rooftop", "Roof line"), hallway: make("hallway", "Hall line") } };
    });
  });
  await page.getByTestId("moment-1").click();
  await expect(page.getByTestId("moment-1")).toHaveClass(/active/);
  await page.getByTestId("moment-next-hallway").click();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().sceneId)).toBe("hallway");
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await expect(page.getByTestId("moment-1")).not.toHaveClass(/active/);

  await page.locator(".v2-scene-switch select").selectOption("rooftop");
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await page.locator(".v2-scene-switch select").selectOption("hallway");
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
});

test("tutorial at 1280x720 keeps every next-destination button inside the strip (en and ru)", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 720 });
  for (const lang of ["en", "ru"] as const) {
    await page.goto("/");
    await page.getByTestId("language-switch").selectOption(lang);
    await page.getByTestId("welcome-start-tutorial").click();
    await expect(page.getByTestId("strip-moments")).toBeVisible();
    const measured = await page.evaluate(() => {
      const scroller = document.querySelector<HTMLElement>('[data-testid="strip-moments"]')!;
      const sr = scroller.getBoundingClientRect();
      const buttons = [...document.querySelectorAll<HTMLElement>('[data-testid^="moment-next-"]')].map((button) => {
        const r = button.getBoundingClientRect();
        return { left: r.left, right: r.right, srLeft: sr.left, srRight: sr.right, scrollWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth };
      });
      return { scrollWidth: scroller.scrollWidth, clientWidth: scroller.clientWidth, buttons };
    });
    expect(measured.scrollWidth, `${lang} horizontal overflow`).toBeLessThanOrEqual(measured.clientWidth + 1);
    expect(measured.buttons.length, `${lang} destinations`).toBeGreaterThan(0);
    for (const button of measured.buttons) {
      expect(button.left, `${lang} destination left`).toBeGreaterThanOrEqual(button.srLeft - 1);
      expect(button.right, `${lang} destination right`).toBeLessThanOrEqual(button.srRight + 1);
    }
  }
});
