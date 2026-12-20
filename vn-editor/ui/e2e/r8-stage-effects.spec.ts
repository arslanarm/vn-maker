// R8 (design/editor-v2 frames 08–10): effects scrubbed from a moment chip,
// "Use for every entrance" with undo, the camera frame dragged and zoomed,
// hotspots drawn on the stage and clicked as the player would, and the
// greyed bar of an old player template. Each runs in English and Russian.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];

const words = {
  en: {
    open: "Open demo project",
    seconds: "s",
    full: "0.60 / 0.60",
    wrote: "Now every character and insert appears this way",
    already: "This entrance already uses the game's usual one",
    every: "Use for every entrance",
    undo: "Undo",
    old: "This preview can't show effects part-way. The settings still work",
    scene: "Use ▶ to watch a scene change",
    zone: "Zone 1",
  },
  ru: {
    open: "Открыть демо-проект",
    seconds: "с",
    full: "0,60 / 0,60",
    wrote: "Теперь так появляются все персонажи и вставки",
    already: "Это появление уже как во всей игре",
    every: "Для всех появлений",
    undo: "Отменить",
    old: "Этот предпросмотр не показывает эффект по ходу. Настройки работают",
    scene: "Смену сцены смотрите кнопкой ▶",
    zone: "Зона 1",
  },
} as const;

type Store = { getState: () => { snapshot: { project: { scenes: Record<string, { steps: any[] }> }; theme: any }; undo: () => void } };

async function openDemo(page: Page, lang: Lang, setup?: () => Promise<void>) {
  await page.goto("/");
  if (setup) await setup();
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: words[lang].open }).click();
  await expect(page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-scene")).toBeVisible({ timeout: 10000 });
  await expect(page.getByTestId("moment-effect-0-entrance")).toBeVisible();
}

const rooftop = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps);
const theme = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot.theme);
const mockScrub = (page: Page) =>
  page.frameLocator('iframe[data-testid="preview-frame"]').locator("body");

async function addMoment(page: Page, type: string) {
  await page.getByTestId("moment-0").hover();
  await page.getByTestId("moment-add-1").click();
  await page.getByTestId(`moment-add-type-${type}`).click();
}

for (const lang of LANGS) {
  test(`${lang}: a moment chip scrubs its entrance on the stage`, async ({ page }) => {
    await openDemo(page, lang);
    const chip = page.getByTestId("moment-effect-0-entrance");
    await chip.click();
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    const panel = page.getByTestId("stage-inspector");
    await expect(panel).toHaveAttribute("data-effect", "entrance");
    const showId = await chip.getAttribute("data-step");

    // The panel sets the effect; the step gets its own fields.
    await panel.locator('[data-testid=effect-kinds] [data-kind="fade"]').click();
    // The chosen kind and pace are drawn blue, unlike the others.
    const look = (selector: string) => panel.locator(selector).evaluate((n) => getComputedStyle(n).borderColor + getComputedStyle(n).backgroundColor);
    await expect(panel.locator('[data-testid=effect-kinds] [data-kind="fade"]')).toHaveAttribute("aria-checked", "true");
    expect(await look('[data-testid=effect-kinds] [data-kind="fade"]')).not.toBe(await look('[data-testid=effect-kinds] [data-kind="none"]'));
    const pace = panel.locator('[data-testid=effect-pace] [aria-checked="true"]');
    await expect(pace).toHaveCount(1);
    expect(await look('[data-testid=effect-pace] [aria-checked="true"]')).not.toBe(await look('[data-testid=effect-pace] [aria-checked="false"] >> nth=0'));
    const seconds = panel.locator("[data-testid=effect-time] input.v2-number");
    // «Время» (#uda4n6az item 4): Russian shows and takes «0,6», English "0.6";
    // the other mark is understood too.
    const own = lang === "ru" ? "0,6" : "0.6";
    const other = lang === "ru" ? "0.7" : "0,7";
    await seconds.fill(other);
    await seconds.press("Enter");
    await expect.poll(async () => (await rooftop(page)).find((step) => step.id === showId)?.transition).toEqual({ kind: "fade", duration_ms: 700 });
    await expect(seconds).toHaveValue(lang === "ru" ? "0,7" : "0.7");
    await seconds.fill(own);
    await seconds.press("Enter");
    await expect.poll(async () => (await rooftop(page)).find((step) => step.id === showId)?.transition).toEqual({ kind: "fade", duration_ms: 600 });
    await expect(seconds).toHaveValue(own);

    // The bar asks the player for the effect part-way.
    const bar = page.getByTestId("scrub-bar");
    await expect(bar).toHaveAttribute("data-mode", "scrub");
    const track = page.getByTestId("scrub-track");
    await track.focus();
    await page.keyboard.press("End");
    await expect(page.getByTestId("scrub-time")).toHaveText(`${words[lang].full} ${words[lang].seconds}`);
    await expect(mockScrub(page)).toHaveAttribute("data-mock-scrub", `${showId}@600`);
    await page.keyboard.press("ArrowLeft");
    await expect(mockScrub(page)).toHaveAttribute("data-mock-scrub", `${showId}@570`);
    await page.keyboard.press("Home");
    await expect(mockScrub(page)).toHaveAttribute("data-mock-scrub", `${showId}@0`);
    await expect(track).toHaveAttribute("aria-valuetext", `${lang === "ru" ? "0,00" : "0.00"} ${words[lang].seconds}`);

    // Another chip (the scene start) asks for its own picture: the scene
    // change, not the entrance's scrubbed pose (#yyv7m7pe).
    await page.keyboard.press("End");
    await expect(mockScrub(page)).toHaveAttribute("data-mock-scrub", `${showId}@600`);
    await page.keyboard.press("Home");
    await expect(mockScrub(page)).toHaveAttribute("data-mock-scrub", `${showId}@0`);
    await page.getByTestId("moment-effect-0-sceneIn").click();
    await expect(bar).toHaveAttribute("data-mode", "sceneInstant");
    await expect(mockScrub(page)).toHaveAttribute("data-mock-scrub", "colour>rooftop@0");
    // Back to the entrance: the player is asked for it again (it plays once from its start).
    await chip.click();
    await expect(bar).toHaveAttribute("data-mode", "scrub");
    await expect(mockScrub(page)).toHaveAttribute("data-mock-scrub", new RegExp(`^${showId}@\\d+$`));

    // Closing the chip settles the stage on the moment again.
    await chip.click();
    await expect(bar).toHaveCount(0);
    await expect(mockScrub(page)).not.toHaveAttribute("data-mock-scrub", /.+/);
  });

  test(`${lang}: reduce motion keeps the bar still but dragging works`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openDemo(page, lang);
    await page.getByTestId("moment-effect-0-entrance").click();
    await page.locator('[data-testid=effect-kinds] [data-kind="dissolve"]').click();
    const seconds = page.locator("[data-testid=effect-time] input.v2-number");
    await seconds.fill("1");
    await seconds.press("Enter");
    const track = page.getByTestId("scrub-track");
    await expect(track).toHaveAttribute("aria-valuemax", "1");
    // No autoplay: the knob stays at the start.
    await expect(track).toHaveAttribute("aria-valuenow", "0");
    const box = (await track.boundingBox())!;
    await page.mouse.move(box.x + 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 4 });
    await page.mouse.up();
    await expect.poll(async () => Number(await track.getAttribute("aria-valuenow"))).toBeGreaterThan(0.3);
  });

  test(`${lang}: Use for every entrance moves the setting into the theme, and Undo brings it back`, async ({ page }) => {
    await openDemo(page, lang);
    await page.getByTestId("moment-effect-0-entrance").click();
    const every = page.getByTestId("effect-every");
    await expect(every).toHaveText(words[lang].every);
    // Nothing of its own yet: faded, with the reason.
    await expect(every).toHaveAttribute("aria-disabled", "true");
    await expect(every).toHaveAttribute("title", words[lang].already);

    await page.locator('[data-testid=effect-kinds] [data-kind="slide"]').click();
    const showId = await page.getByTestId("moment-effect-0-entrance").getAttribute("data-step");
    await expect.poll(async () => (await rooftop(page)).find((step) => step.id === showId)?.transition).toEqual({ kind: "slide" });
    await expect(every).not.toHaveAttribute("aria-disabled", "true");
    await every.click();

    const note = page.getByTestId("effect-every-note");
    await expect(note).toContainText(words[lang].wrote);
    await expect.poll(async () => (await theme(page))?.transitions?.show?.kind).toBe("slide");
    expect((await rooftop(page)).find((step) => step.id === showId)?.transition).toBeUndefined();

    // One undo step brings back both the moment's own setting and the theme.
    await note.getByTestId("effect-every-undo").click();
    await expect(note).toHaveCount(0);
    await expect.poll(async () => (await rooftop(page)).find((step) => step.id === showId)?.transition).toEqual({ kind: "slide" });
    expect((await theme(page))?.transitions?.show?.kind ?? "none").not.toBe("slide");
  });

  test(`${lang}: the camera frame is dragged and zoomed on the stage, one undo step each`, async ({ page }) => {
    await openDemo(page, lang);
    await addMoment(page, "camera");
    const chip = page.getByTestId("moment-effect-1-camera");
    // A new camera opens its frame on the stage at once (F7).
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    const frame = page.getByTestId("camera-frame");
    await expect(frame).toBeVisible();
    await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-effect", "camera");
    // "Player will see": the player's own still of the moment.
    await expect(page.getByTestId("camera-player-sees").locator("[data-still]")).toHaveAttribute("data-still", "1");
    // Aiming shows the whole picture.
    await expect(page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-scene")).toHaveAttribute("data-zoom", "1");
    const cameraId = await chip.getAttribute("data-step");
    const camera = async () => (await rooftop(page)).find((step) => step.id === cameraId);
    const added = await camera();

    // Zoom: pull the bottom-right corner in.
    const corner = (await page.getByTestId("camera-corner-se").boundingBox())!;
    await page.mouse.move(corner.x + 5, corner.y + 5);
    await page.mouse.down();
    await page.mouse.move(corner.x - 300, corner.y - 170, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await camera())?.zoom ?? 1).toBeGreaterThan(1.2);
    const zoomed = await camera();
    // Aim: drag the frame right and down.
    const box = (await frame.boundingBox())!;
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width / 2 + 120, box.y + box.height / 2 + 50, { steps: 6 });
    await page.mouse.up();
    await expect.poll(async () => (await camera())?.x).toBeGreaterThan(zoomed.x);
    const aimed = await camera();
    expect(aimed.zoom).toBe(zoomed.zoom);
    // The panel shows the same numbers (decimal mark of the language).
    const shownZoom = lang === "ru" ? String(aimed.zoom).replace(".", ",") : String(aimed.zoom);
    await expect(page.getByTestId("camera-zoom").locator("input.v2-number")).toHaveValue(shownZoom);
    // Keyboard aims too: 1% per arrow.
    await frame.focus();
    await page.keyboard.press("ArrowLeft");
    await expect.poll(async () => (await camera())?.x).toBeCloseTo(aimed.x - 0.01, 3);

    // Each drag (and the key) was one undo step.
    const undo = page.getByRole("button", { name: words[lang].undo, exact: true }).first();
    await undo.click();
    await expect.poll(async () => (await camera())?.x).toBe(aimed.x);
    await undo.click();
    await expect.poll(async () => (await camera())?.x).toBe(zoomed.x);
    await undo.click();
    await expect.poll(async () => await camera()).toEqual(added);
  });

  test(`${lang}: a rectangle and a free-shape hotspot are drawn on the stage, then clicked as the player sees them`, async ({ page }) => {
    await openDemo(page, lang);
    await addMoment(page, "hotspots");
    const overlay = page.getByTestId("hotspot-edit-overlay");
    await expect(page.getByTestId("hotspot-toolbar")).toBeVisible();
    const hotspots = async () => (await rooftop(page)).find((step) => step.type === "hotspots").hotspots ?? [];
    const area = (await overlay.boundingBox())!;

    await page.getByTestId("hotspot-tool-rect").click();
    await expect(page.getByTestId("hotspot-tool-rect")).toHaveAttribute("aria-pressed", "true");
    await page.mouse.move(area.x + area.width * 0.1, area.y + area.height * 0.15);
    await page.mouse.down();
    await page.mouse.move(area.x + area.width * 0.35, area.y + area.height * 0.45, { steps: 5 });
    await page.mouse.up();
    await expect.poll(async () => (await hotspots())[0]?.area?.kind).toBe("rect");
    // The new zone is chosen, named on the stage and open in the panel.
    const zone = page.getByTestId("hotspot-zone-0");
    await expect(zone).toHaveAttribute("aria-label", words[lang].zone);
    await expect(zone).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("hotspot-hotspots[0]")).toHaveClass(/selected/);
    // Undo has an accessible name, and the ordinary zone panel has no bug-report details (F10/F11).
    const hotspotUndo = page.getByTestId("hotspot-undo");
    await expect(hotspotUndo).toHaveAttribute("aria-label", lang === "ru" ? "Отменить" : "Undo");
    await expect(hotspotUndo).toHaveAttribute("title", lang === "ru" ? "Отменить" : "Undo");
    await expect(page.getByTestId("stage-inspector").getByTestId("details-fold")).toHaveCount(0);

    await page.getByTestId("hotspot-tool-free").click();
    const cx = area.x + area.width * 0.65;
    const cy = area.y + area.height * 0.4;
    await page.mouse.move(cx, cy - 80);
    await page.mouse.down();
    for (const [dx, dy] of [[70, -40], [110, 20], [80, 90], [0, 110], [-70, 60], [-80, -20]]) {
      await page.mouse.move(cx + dx, cy + dy, { steps: 4 });
    }
    await page.mouse.up();
    await expect.poll(async () => (await hotspots())[1]?.area?.kind).toBe("polygon");
    expect((await hotspots())[1].area.points.length).toBeGreaterThanOrEqual(3);

    // The free shape leads to the hallway.
    await expect(page.getByTestId("hotspot-hotspots[1]")).toHaveClass(/selected/);
    const item = page.getByTestId("hotspot-fields");
    await item.locator("select").filter({ has: page.locator('option[value="goto"]') }).selectOption("goto");
    await item.locator("select").filter({ has: page.locator('option[value="hallway"]') }).selectOption("hallway");
    await expect.poll(async () => (await hotspots())[1].then).toEqual({ goto: "hallway" });

    // Play it: the stage as the player sees it, and click both zones.
    await page.getByTestId("hotspot-tool-player").click();
    // The player has the last edit (the goto) before the zones are clicked:
    // a later still would draw them again, unvisited (#3wk99z9q).
    await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
    const player = page.frameLocator('iframe[data-testid="preview-frame"]');
    for (const id of ["hotspot_1", "hotspot_2"]) {
      const spot = player.locator(`[data-hotspot="${id}"]`);
      await expect(spot).toBeVisible();
      await spot.click();
      await expect(spot).toHaveClass(/visited/);
    }

    // Delete from the keyboard: back to editing, choose the rectangle, Delete.
    await page.getByTestId("hotspot-tool-player").click();
    await page.getByTestId("hotspot-zone-0").focus();
    await page.keyboard.press("Delete");
    await expect.poll(async () => (await hotspots()).length).toBe(1);
  });

  test(`${lang}: an old player template shows a greyed bar with the reason, and the panel still edits`, async ({ page }) => {
    await openDemo(page, lang, async () => {
      await page.evaluate(() => localStorage.setItem("vn-mock-no-scrub", "1"));
    });
    await page.getByTestId("moment-effect-0-entrance").click();
    const bar = page.getByTestId("scrub-bar");
    await expect(bar).toHaveAttribute("data-mode", "old");
    await expect(page.getByTestId("scrub-why")).toHaveText(words[lang].old);
    // The reason is never cut, even at 1280.
    await page.setViewportSize({ width: 1280, height: 720 });
    await expect.poll(() => page.getByTestId("scrub-why").evaluate((n) => n.scrollWidth <= n.clientWidth && n.scrollHeight <= n.clientHeight)).toBe(true);
    await expect(page.getByTestId("scrub-play")).toBeDisabled();
    await page.locator('[data-testid=effect-kinds] [data-kind="zoom"]').click();
    const showId = await page.getByTestId("moment-effect-0-entrance").getAttribute("data-step");
    await expect.poll(async () => (await rooftop(page)).find((step) => step.id === showId)?.transition?.kind).toBe("zoom");

    // A scene change is watched with ▶ on a template from before either scrub.
    await page.getByTestId("moment-effect-0-sceneIn").click();
    await expect(bar).toHaveAttribute("data-mode", "scene");
    await expect(page.getByTestId("scrub-why")).toHaveText(words[lang].scene);
  });
}

for (const lang of LANGS) {
  test(`${lang}: at 1280 the effect tiles keep whole words and fit their labels`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await openDemo(page, lang);
    for (const effect of ["entrance", "background"]) {
      const chip = page.getByTestId(`moment-effect-0-${effect}`);
      if (!(await chip.count())) continue;
      await chip.click();
      await expect(page.getByTestId("stage-inspector")).toHaveAttribute("data-effect", effect);
      const tiles = page.locator("[data-testid=effect-kinds] .effect-kind");
      await expect(tiles.first()).toBeVisible();
      const broken = await tiles.evaluateAll((all) =>
        all.flatMap((tile) => {
          const label = tile.querySelector("span") as HTMLElement;
          const problems: string[] = [];
          if (label.scrollWidth > label.clientWidth + 0.5 || tile.scrollWidth > tile.clientWidth + 0.5) problems.push(`${label.textContent} overflows`);
          const text = label.firstChild as Text;
          const words = [...(text.textContent ?? "").matchAll(/\S+/g)];
          for (const word of words) {
            const range = document.createRange();
            range.setStart(text, word.index!);
            range.setEnd(text, word.index! + word[0].length);
            const lines = new Set([...range.getClientRects()].filter((r) => r.width > 0).map((r) => Math.round(r.top)));
            if (lines.size > 1) problems.push(`${word[0]} is split`);
          }
          return problems;
        }),
      );
      expect(broken).toEqual([]);
    }
  });
}

for (const lang of LANGS) {
  test(`${lang}: the first click on the camera's bar shows the move at that time`, async ({ page }) => {
    await openDemo(page, lang);
    await addMoment(page, "camera");
    const chip = page.getByTestId("moment-effect-1-camera");
    await expect(chip).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("camera-frame")).toBeVisible();
    const cameraId = await chip.getAttribute("data-step");
    const time = page.getByTestId("camera-time").locator("input.v2-number");
    await time.fill("1");
    await time.press("Enter");
    const track = page.getByTestId("scrub-track");
    await expect(track).toHaveAttribute("aria-disabled", "false");
    const box = (await track.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    // The frame gives way to the player's own picture, half-way through the move.
    await expect(page.getByTestId("camera-frame")).toHaveCount(0);
    await expect.poll(async () => Number((await mockScrub(page).getAttribute("data-mock-scrub"))?.split("@")[1] ?? 0)).toBeGreaterThan(300);
    expect((await mockScrub(page).getAttribute("data-mock-scrub"))?.startsWith(`${cameraId}@`)).toBe(true);
    await expect(page.getByTestId("scrub-bar")).toHaveAttribute("data-mode", "scrub");
    await expect.poll(async () => Number(await track.getAttribute("aria-valuenow"))).toBeGreaterThan(0.3);
  });
}
