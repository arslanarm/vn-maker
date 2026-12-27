// #3p9cf74n: after an edit of the theme the Screens preview loads a new player.
// Until its page has come, the player before it is still in the frame and
// answers the overlay. The answers of each player carry its own count of states
// (`revision`), and a new player counts from the start again. The overlay must
// not hold the new player's answers against the old one's count: a click on the
// title then selected nothing, and went on selecting nothing until a restart.
//
// The mock player of a screen never counts past 1, so the first player here is
// given a higher count, as a real player has after a few states.
import { expect, test, type Page } from "@playwright/test";

const PAGE = /mock-player\/index\.html/;

type Lang = "en" | "ru";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const T = {
  en: { open: "Open demo project", screens: "Screens" },
  ru: { open: "Открыть демо-проект", screens: "Экраны" },
} as const;

const frame = (page: Page) => page.locator('iframe[title="player-preview"]');
const titleText = (page: Page) => page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-text="title.title"]');
const selected = (page: Page) => page.getByTestId("visual-outline-selected");
const overlay = (page: Page) => page.getByTestId("visual-overlay");

async function clickTitle(page: Page) {
  await expect(titleText(page)).toBeVisible();
  const box = (await titleText(page).boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

for (const lang of ["en", "ru"] as Lang[]) {
  test(`${lang}: the first click after a theme edit selects the title, though the new player counts from the start`, async ({ page }) => {
    let pages = 0;
    let arrive = () => {};
    const held = new Promise<void>((resolve) => { arrive = resolve; });
    await page.route(PAGE, async (route) => {
      pages += 1;
      if (pages === 1) {
        // The first player has shown a few states already.
        const response = await route.fetch();
        const body = (await response.text()).replace("let revision = 1;", "let revision = 3;");
        await route.fulfill({ response, body });
        return;
      }
      // The new player's page comes only when the test lets it.
      await held;
      await route.continue().catch(() => undefined);
    });

    await page.goto("/");
    if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
    await page.getByRole("button", { name: T[lang].open }).click();
    await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
    await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
    expect(pages).toBe(1);
    // The first player answers clicks.
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    await page.keyboard.press("Escape");
    await expect(selected(page)).toHaveCount(0);

    const before = await frame(page).getAttribute("src");
    await page.evaluate(() => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
      const theme = structuredClone(store.snapshot.theme ?? {});
      theme.title = { ...(theme.title ?? {}), background_color: "#203040" };
      store.updateTheme(theme);
    });
    await expect(frame(page)).not.toHaveAttribute("src", before!);
    expect(pages).toBe(2);
    // The overlay has started again, and the old player, still in the frame,
    // has answered it.
    await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1");

    arrive();
    await expect(frame(page)).toHaveAttribute("data-preview-ready", "1");
    await expect.poll(() => frame(page).evaluate((element: HTMLIFrameElement) => element.contentWindow?.location.href ?? "")).not.toBe(before);
    await expect(titleText(page)).toBeVisible();

    // The first click once the preview is shown again.
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    // And the clicks after it.
    await page.keyboard.press("Escape");
    await expect(selected(page)).toHaveCount(0);
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
  });
}

// The new player may answer only after the overlay's first question has timed
// out (1.5 s). Until it answers, no frame of the page before is shown, and the
// selection is kept for when it does.
test("a new player that answers late is still asked, and the old page's frames are gone meanwhile", async ({ page }) => {
  let pages = 0;
  let arrive = () => {};
  const held = new Promise<void>((resolve) => { arrive = resolve; });
  await page.route(PAGE, async (route) => {
    pages += 1;
    const response = await route.fetch();
    let body = await response.text();
    if (pages === 1) {
      body = body.replace("let revision = 1;", "let revision = 3;");
    } else {
      await held;
      // Says it is ready at once, answers questions only 2.5 s after its page started.
      const gate = 'if (data.type !== "vn-preview-visual" || typeof data.seq !== "number") return;';
      expect(body).toContain(gate);
      body = body.replace(gate, `${gate} if (performance.now() < 2500) return;`);
    }
    await route.fulfill({ response, body }).catch(() => undefined);
  });

  await page.goto("/");
  await page.getByRole("button", { name: T.en.open }).click();
  await page.getByRole("button", { name: T.en.screens, exact: true }).click();
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");

  const before = await frame(page).getAttribute("src");
  await page.evaluate(() => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.title = { ...(theme.title ?? {}), background_color: "#203040" };
    store.updateTheme(theme);
  });
  await expect(frame(page)).not.toHaveAttribute("src", before!);
  // The old player, still in the frame, has answered the restarted overlay.
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1");
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");

  arrive();
  // The new page is in, its player not answering yet: nothing to click or drag
  // from the page before, and the title is still the selected element.
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "waiting");
  await expect(selected(page)).toHaveCount(0);
  await expect(page.getByTestId("visual-drag-root")).toHaveCount(0);
  await expect(page.getByTestId("visual-outline-hover")).toHaveCount(0);
  expect(await page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().visualSelectedId)).toBe("title.title");

  // It answers once it can, without a ready message after that.
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "ready", { timeout: 10_000 });
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
});

const changeTheme = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.title = { ...(theme.title ?? {}), background_color: "#203040" };
    store.updateTheme(theme);
  });

// While the overlay waits it asks again and again. A slow player then answers
// all of it at once: the frames must come back once, and the selection stay.
test("a slow player's answers coming all at once neither blink the frames nor drop the selection", async ({ page }) => {
  let pages = 0;
  await page.route(PAGE, async (route) => {
    pages += 1;
    if (pages === 1) return route.continue();
    const response = await route.fetch();
    const gate = 'if (data.type !== "vn-preview-visual" || typeof data.seq !== "number") return;';
    const body = await response.text();
    expect(body).toContain(gate);
    // Holds the questions until there are five, then answers them in one go,
    // each with a newer count of states.
    const hold = `
      if (!window.__open) {
        const held = (window.__held = window.__held || []);
        held.push(data);
        if (held.length < 5) return;
        window.__open = true;
        for (const question of held) {
          revision += 1;
          window.dispatchEvent(new MessageEvent("message", { data: question, source: window.parent }));
        }
        return;
      }`;
    await route.fulfill({ response, body: body.replace(gate, gate + hold) }).catch(() => undefined);
  });

  await page.goto("/");
  await page.getByRole("button", { name: T.en.open }).click();
  await page.getByRole("button", { name: T.en.screens, exact: true }).click();
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");

  // What the artist would see, from the edit on.
  await page.evaluate(() => {
    const seen = { player: [] as string[], outline: [] as string[], selection: [] as unknown[], answers: 0 };
    (window as any).__seen = seen;
    const root = document.querySelector('[data-testid="visual-overlay"]')!;
    const drawn = () => {
      const box = root.querySelector<HTMLElement>('[data-testid="visual-outline-selected"]');
      return box ? `${box.dataset.visualElementId} ${box.style.cssText}` : "none";
    };
    const note = (list: unknown[], value: unknown) => { if (list[list.length - 1] !== value) list.push(value); };
    const look = () => {
      note(seen.player, root.getAttribute("data-visual-player"));
      note(seen.outline, drawn());
    };
    look();
    new MutationObserver(look).observe(root, { attributes: true, childList: true, subtree: true });
    const store = (window as any).__VN_EDITOR_STORE__;
    note(seen.selection, store.getState().visualSelectedId);
    store.subscribe((state: any) => note(seen.selection, state.visualSelectedId));
    window.addEventListener("message", (event) => {
      if (event.data?.type === "vn-preview-visual-result" && event.data.op === "elements" && event.data.revision > 1) seen.answers += 1;
    });
  });
  await changeTheme(page);
  await expect.poll(() => page.evaluate(() => (window as any).__seen.answers)).toBeGreaterThanOrEqual(5);
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "ready");
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");

  const seen = await page.evaluate(() => (window as any).__seen);
  expect(seen.player).toEqual(["ready", "waiting", "ready"]);
  expect(seen.outline).toHaveLength(3);
  expect(seen.outline[1]).toBe("none");
  expect(seen.outline[2]).toBe(seen.outline[0]);
  expect(seen.selection).toEqual(["title.title"]);

  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
});

// A player from before the visual query says so, and is not asked for ever.
test("a new player without the visual query is not asked again after it says so", async ({ page }) => {
  let pages = 0;
  await page.route(PAGE, async (route) => {
    pages += 1;
    if (pages === 1) return route.continue();
    const response = await route.fetch();
    const text = await response.text();
    const ability = 'visual_query: params.get("visual_edit") === "1" ? 1 : 0,';
    const gate = 'if (data.type !== "vn-preview-visual" || typeof data.seq !== "number") return;';
    expect(text).toContain(ability);
    expect(text).toContain(gate);
    const body = text
      .replace(ability, "")
      .replace(gate, `if (data.type === "preview_capabilities_request") window.__asked = (window.__asked || 0) + 1; ${gate} return;`);
    await route.fulfill({ response, body }).catch(() => undefined);
  });

  await page.goto("/");
  await page.getByRole("button", { name: T.en.open }).click();
  await page.getByRole("button", { name: T.en.screens, exact: true }).click();
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
  await changeTheme(page);
  await expect(page.getByTestId("visual-unsupported")).toBeVisible();
  await expect(frame(page)).toHaveAttribute("data-preview-ready", "1");

  // The overlay's turn comes every 250 ms: over eight such turns, counted in
  // the page, nothing more is asked.
  const [before, after] = await frame(page).evaluate((element: HTMLIFrameElement) => {
    const asked = () => (element.contentWindow as any).__asked ?? 0;
    return new Promise<[number, number]>((resolve) => {
      const start = asked();
      let turns = 0;
      const timer = window.setInterval(() => {
        turns += 1;
        if (turns < 8) return;
        window.clearInterval(timer);
        resolve([start, asked()]);
      }, 250);
    });
  });
  expect(before).toBeGreaterThan(0);
  expect(after).toBe(before);
  await expect(page.getByTestId("visual-unsupported")).toBeVisible();
});
