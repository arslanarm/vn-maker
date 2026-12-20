// #cagsjbuh: «Как видит игрок» shows the whole game frame. The zone toolbar
// goes away while the mode is on (its toggle moves to the «Превью шага» row),
// so no editor element but the click note lies over the frame. Leaving the
// mode brings the toolbar back where it was. Each runs in English and Russian.
import { expect, test, type Page } from "@playwright/test";
import { addStep } from "./v2";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];
const OPEN = { en: "Open demo project", ru: "Открыть демо-проект" } as const;

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const ZONES = {
  type: "hotspots",
  complete: "all_required",
  hotspots: [
    { id: "door", area: { kind: "rect", x: 0.2, y: 0.2, w: 0.2, h: 0.4 }, tooltip: "Door", then: { goto: "talk" } },
    { id: "sign", area: { kind: "rect", x: 0.6, y: 0.2, w: 0.2, h: 0.2 }, tooltip: "Sign", required: true, then: "continue" },
  ],
};

async function zonesMoment(page: Page, lang: Lang) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: OPEN[lang] }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "hotspots");
  await page.evaluate((zones) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const scene = store.snapshot.project.scenes.rooftop;
    const index = scene.steps.findIndex((step: { type: string }) => step.type === "hotspots");
    store.updateStep("rooftop", index, { ...scene.steps[index], ...zones });
  }, ZONES);
  await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
}

/**
 * Editor elements (outside the game's iframe) that draw something over the
 * visible frame: text, a control, or a background/border/shadow. Containers
 * the frame sits in and transparent layers over it draw nothing and are left
 * out; the click note (and what is inside it) is reported as "note".
 */
const coveringFrame = (page: Page) =>
  page.evaluate(() => {
    const frame = document.querySelector('iframe[data-testid="preview-frame"]')!;
    const f = frame.getBoundingClientRect();
    const found: string[] = [];
    for (const el of Array.from(document.body.querySelectorAll<HTMLElement>("*"))) {
      if (el === frame || el.contains(frame) || el.tagName === "IFRAME") continue;
      const r = el.getBoundingClientRect();
      if (r.width < 1 || r.height < 1) continue;
      if (r.right <= f.left || r.left >= f.right || r.bottom <= f.top || r.top >= f.bottom) continue;
      const style = getComputedStyle(el);
      if (style.visibility === "hidden" || Number(style.opacity) === 0) continue;
      const transparent = (color: string) => color === "transparent" || /rgba\(.*,\s*0\)$/.test(color);
      const ownText = Array.from(el.childNodes).some((node) => node.nodeType === Node.TEXT_NODE && node.textContent!.trim() !== "");
      const draws =
        ownText ||
        ["BUTTON", "INPUT", "SELECT", "TEXTAREA", "IMG", "SVG", "CANVAS", "VIDEO"].includes(el.tagName.toUpperCase()) ||
        !transparent(style.backgroundColor) ||
        style.backgroundImage !== "none" ||
        style.boxShadow !== "none" ||
        ["Top", "Right", "Bottom", "Left"].some((side) => parseFloat(style.getPropertyValue(`border-${side.toLowerCase()}-width`)) > 0 && !transparent(style.getPropertyValue(`border-${side.toLowerCase()}-color`)));
      if (!draws) continue;
      found.push(el.closest('[data-testid="hotspot-click-note"]') ? "note" : el.dataset.testid || `${el.tagName.toLowerCase()}.${el.className}`);
    }
    return [...new Set(found)];
  });

for (const lang of LANGS) {
  test(`${lang}: as the player sees it, nothing but the click note lies over the game frame`, async ({ page }) => {
    await zonesMoment(page, lang);
    const toolbar = page.getByTestId("hotspot-toolbar");
    const toggle = page.getByTestId("hotspot-tool-player");
    await expect(toolbar).toBeVisible();
    await expect(toolbar.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "false");
    const before = await toolbar.boundingBox();
    // The editing mode does put its toolbar on the frame (the probe sees it).
    expect(await coveringFrame(page)).toContain("hotspot-toolbar");

    await toggle.click();
    // The toggle, pressed, is now in the «Превью шага» row, and the toolbar is gone.
    await expect(page.locator(".step-preview-head").getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "true");
    await expect(toggle).toHaveCount(1);
    await expect(toolbar).toHaveCount(0);
    await expect(page.getByTestId("preview-frame")).toHaveAttribute("data-still-settled", "1");
    const player = page.frameLocator('iframe[data-testid="preview-frame"]');
    await player.locator('[data-hotspot="sign"]').click();
    await expect(page.getByTestId("hotspot-click-note")).toBeVisible();
    expect(await coveringFrame(page)).toEqual(["note"]);
    const frame = (await page.getByTestId("preview-frame").boundingBox())!;
    const pressed = (await toggle.boundingBox())!;
    expect(pressed.y).toBeGreaterThanOrEqual(frame.y + frame.height);

    // Off again: the toolbar is back where it was, with the toggle in it.
    await toggle.click();
    await expect(toolbar).toBeVisible();
    await expect(toolbar.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "false");
    await expect(page.locator(".step-preview-head").getByTestId("hotspot-tool-player")).toHaveCount(0);
    expect(await toolbar.boundingBox()).toEqual(before);
  });

  test(`${lang}: turning the mode off from the keyboard keeps the focus on its toggle`, async ({ page }) => {
    await zonesMoment(page, lang);
    await page.getByTestId("hotspot-tool-player").click();
    const pressed = page.locator(".step-preview-head").getByTestId("hotspot-tool-player");
    await expect(pressed).toHaveAttribute("aria-pressed", "true");
    await pressed.focus();
    await page.keyboard.press("Enter");
    const toggle = page.getByTestId("hotspot-toolbar").getByTestId("hotspot-tool-player");
    await expect(toggle).toHaveAttribute("aria-pressed", "false");
    await expect(toggle).toBeFocused();
  });
}
