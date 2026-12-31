// #3p9cf74n: after an edit of the theme the Screens preview loads a new player.
// Until its page has come and drawn the edit, the player before it stays on the
// stage and answers the overlay (#838ernaz: the new page loads out of sight). The answers of each player carry its own count of states
// (`revision`), and a new player counts from the start again. The overlay must
// not hold the new player's answers against the old one's count: a click on the
// title then selected nothing, and went on selecting nothing until a restart.
//
// The mock player of a screen never counts past 1, so the first player here is
// given a higher count, as a real player has after a few states.
import { expect, test, type Page } from "@playwright/test";

// The demo opens in Scenes, and its stage loads the same mock player a moment
// later: on a busy computer that page comes before the one of Screens. Only the
// pages of the Screens preview are counted and changed here.
const PAGE = /mock-player\/index\.html\?.*\bscreen=title\b/;
const STAGE_PAGE = /mock-player\/index\.html\?(?!.*\bscreen=)/;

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

async function openScreens(page: Page, lang: Lang = "en", afterStage = false) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  const stage = afterStage ? page.waitForRequest(STAGE_PAGE) : null;
  await page.getByRole("button", { name: T[lang].open }).click();
  await stage;
  await page.getByRole("button", { name: T[lang].screens, exact: true }).click();
  await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
}

const changeTheme = (page: Page) =>
  page.evaluate(() => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const theme = structuredClone(store.snapshot.theme ?? {});
    theme.title = { ...(theme.title ?? {}), background_color: "#203040" };
    store.updateTheme(theme);
  });

for (const lang of ["en", "ru"] as Lang[]) {
  test(`${lang}: the first click after a theme edit selects the title, though the new player counts from the start`, async ({ page }) => {
    let pages = 0;
    let edited = false;
    let arrive = () => {};
    const held = new Promise<void>((resolve) => { arrive = resolve; });
    await page.route(PAGE, async (route) => {
      pages += 1;
      if (!edited) {
        // The player before the edit has shown a few states already.
        const response = await route.fetch();
        const body = (await response.text()).replace("let revision = 1;", "let revision = 3;");
        await route.fulfill({ response, body });
        return;
      }
      // The new player's page comes only when the test lets it.
      await held;
      await route.continue().catch(() => undefined);
    });

    // In en, always after the stage of Scenes has asked for its own player.
    await openScreens(page, lang, lang === "en");
    expect(pages).toBe(1);
    // The first player answers clicks.
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    await page.keyboard.press("Escape");
    await expect(selected(page)).toHaveCount(0);

    const before = await frame(page).getAttribute("src");
    edited = true;
    await changeTheme(page);
    await expect.poll(() => pages).toBe(2);
    // The new page is on its way: the old player is still on the stage, has the
    // edit too, and answers clicks.
    expect(await frame(page).getAttribute("src")).toBe(before);
    await expect(overlay(page)).toHaveAttribute("data-visual-supported", "1");
    await clickTitle(page);
    await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
    await page.keyboard.press("Escape");
    await expect(selected(page)).toHaveCount(0);

    arrive();
    await expect(frame(page)).not.toHaveAttribute("src", before!);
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

// The new player may answer only long after it is ready. Until it has, it is not
// shown: the player before it stays, with its frames, and still takes clicks.
test("a new player that answers late is still asked, and the old one works meanwhile", async ({ page }) => {
  let edited = false;
  let arrive = () => {};
  const held = new Promise<void>((resolve) => { arrive = resolve; });
  await page.route(PAGE, async (route) => {
    const fresh = edited;
    const response = await route.fetch();
    let body = await response.text();
    if (!fresh) {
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

  await openScreens(page);
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");

  const before = await frame(page).getAttribute("src");
  edited = true;
  await changeTheme(page);
  const next = page.locator('iframe[title="player-preview-next"]');
  await expect(next).toHaveCount(1);
  arrive();
  await expect.poll(() => next.evaluate((node: HTMLIFrameElement) => node.contentDocument?.querySelector('[data-mock-text="title.title"]') != null)).toBe(true);
  // The new page is in, its player not answering yet.
  expect(await frame(page).getAttribute("src")).toBe(before);
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "ready");
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
  expect(await frame(page).getAttribute("src")).toBe(before);

  // It answers once it can, without a ready message after that.
  await expect(frame(page)).not.toHaveAttribute("src", before!, { timeout: 10_000 });
  await expect(next).toHaveCount(0);
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "ready");
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
});

// A player on its way in is asked again and again. A slow one then answers all of
// it at once: the frames must not blink or move, and the selection stay.
test("a slow player's answers coming all at once neither blink the frames nor drop the selection", async ({ page }) => {
  let edited = false;
  await page.route(PAGE, async (route) => {
    if (!edited) return route.continue();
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

  await openScreens(page);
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
  edited = true;
  const before = await frame(page).getAttribute("src");
  await changeTheme(page);
  await expect.poll(() => page.evaluate(() => (window as any).__seen.answers)).toBeGreaterThanOrEqual(5);
  await expect(frame(page)).not.toHaveAttribute("src", before!);
  await expect(overlay(page)).toHaveAttribute("data-visual-player", "ready");
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");

  const seen = await page.evaluate(() => (window as any).__seen);
  // One pause, for the edit itself; none for the page.
  expect(seen.player).toEqual(["ready", "waiting", "ready"]);
  expect(seen.outline).toHaveLength(1);
  expect(seen.outline[0]).toContain("title.title");
  expect(seen.selection).toEqual(["title.title"]);

  await page.keyboard.press("Escape");
  await expect(selected(page)).toHaveCount(0);
  await clickTitle(page);
  await expect(selected(page)).toHaveAttribute("data-visual-element-id", "title.title");
});

// A player from before the visual query says so, and is not asked for ever.
test("a new player without the visual query is not asked again after it says so", async ({ page }) => {
  let edited = false;
  await page.route(PAGE, async (route) => {
    if (!edited) return route.continue();
    const response = await route.fetch();
    const text = await response.text();
    const ability = 'visual_query: params.get("visual_edit") === "1" ? 1 : 0,';
    const gate = 'if (data.type !== "vn-preview-visual" || typeof data.seq !== "number") return;';
    expect(text).toContain(ability);
    expect(text).toContain(gate);
    const body = text
      .replace(ability, "")
      .replace(gate, `if (data.type === "preview_capabilities_request" || data.type === "vn-preview-visual") window.__asked = (window.__asked || 0) + 1; ${gate} return;`);
    await route.fulfill({ response, body }).catch(() => undefined);
  });

  await openScreens(page);
  edited = true;
  await changeTheme(page);
  await expect(page.getByTestId("visual-unsupported")).toBeVisible();
  await expect(frame(page)).toHaveAttribute("data-preview-ready", "1");

  // The overlay asks what the player can do every 250 ms, and for the frames
  // every 1.6 s: over sixteen turns of 250 ms, counted in the page, neither is asked.
  // A page that has only now loaded whole (its pictures too) is a new player and
  // is asked once more, so the count starts a turn after that.
  const [before, after] = await frame(page).evaluate((element: HTMLIFrameElement) => {
    const asked = () => (element.contentWindow as any).__asked ?? 0;
    return new Promise<[number, number]>((resolve) => {
      let start = 0;
      let turns = -1;
      const timer = window.setInterval(() => {
        if (turns < 0 && element.contentDocument?.readyState !== "complete") return;
        turns += 1;
        if (turns === 0) start = asked();
        if (turns < 16) return;
        window.clearInterval(timer);
        resolve([start, asked()]);
      }, 250);
    });
  });
  expect(before).toBeGreaterThan(0);
  expect(after).toBe(before);
  await expect(page.getByTestId("visual-unsupported")).toBeVisible();
});
