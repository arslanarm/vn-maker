import { expect, test, type Page } from "@playwright/test";

const TEXT = {
  en: {
    open: "Open demo project",
    hotspotsHint: "Draw the first zone: Rectangle or Free shape below.",
    newMoment: "New moment",
    after1: "Goes after moment 1.",
    beforeChoice: (n: string) => `Goes before moment ${n} (choice).`,
    setTime: "Set a time to see the effect",
  },
  ru: {
    open: "Открыть демо-проект",
    hotspotsHint: "Нарисуйте первую зону: «Прямоугольник» или «Свободная форма» внизу.",
    newMoment: "Новый момент",
    after1: "Встанет после момента 1.",
    beforeChoice: (n: string) => `Встанет перед моментом ${n} (выбор).`,
    setTime: "Задайте время, чтобы увидеть эффект",
  },
} as const;

async function openDemo(page: Page, lang: "en" | "ru") {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: TEXT[lang].open }).click();
  await expect(page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-scene")).toBeVisible({ timeout: 10_000 });
  await expect(page.getByTestId("moment-effect-0-entrance")).toBeVisible();
}

async function addAfterFirst(page: Page, type: string) {
  await page.getByTestId("moment-0").hover();
  await page.getByTestId("moment-add-1").click();
  await page.getByTestId(`moment-add-type-${type}`).click();
}

for (const lang of ["en", "ru"] as const) {
  test(`${lang}: an empty zones moment is a quiet hint, not a failed preview (F6)`, async ({ page }) => {
    await openDemo(page, lang);
    await addAfterFirst(page, "hotspots");
    await expect(page.getByTestId("hotspot-toolbar")).toBeVisible();
    await expect(page.getByTestId("stage-hotspots-hint")).toHaveText(TEXT[lang].hotspotsHint);
    await expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-still-settled", "1");
    await expect(page.getByTestId("preview-error")).toHaveCount(0);
    // No note about a later moment's choice on the empty zones frame.
    await expect(page.getByTestId("preview-assumed")).toHaveCount(0);
    // The card's "!" and the Problems entry stay: export still needs a zone.
    await expect(page.locator('[data-testid^="moment-warning-"]')).toHaveCount(1);
    await expect(page.getByTestId("rail-problems-count")).toBeVisible();
  });

  test(`${lang}: a scene change with an effect at 0 s asks for a time (F8)`, async ({ page }) => {
    await openDemo(page, lang);
    const count = await page.locator('[data-testid^="moment-col-"]').count();
    await page.getByTestId(`moment-${count - 1}`).click();
    await page.locator('[data-testid^="moment-effect-"][data-testid$="-sceneOut"]').click();
    const bar = page.getByTestId("scrub-bar");
    await expect(bar).toHaveAttribute("data-mode", "sceneInstant");
    const panel = page.getByTestId("stage-inspector");
    await panel.locator('[data-testid=effect-kinds] [data-kind="fade"]').click();
    const time = panel.locator("[data-testid=effect-time] input.v2-number");
    await time.fill("0");
    await time.press("Enter");
    await expect(bar).toHaveAttribute("data-mode", "sceneSetTime");
    await expect(page.getByTestId("scrub-why")).toHaveText(TEXT[lang].setTime);
  });

  test(`${lang}: New moment says where it goes, after a moment or before the closing choice (F12)`, async ({ page }) => {
    await openDemo(page, lang);
    await page.getByTestId("moment-0").hover();
    await page.getByTestId("moment-add-1").click();
    const menu = page.getByTestId("moment-add-menu");
    await expect(menu.locator(".v2-add-menu-title")).toHaveText(TEXT[lang].newMoment);
    await expect(page.getByTestId("moment-add-placement")).toHaveText(TEXT[lang].after1);
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    const choiceCard = page.locator(".v2-moment-col").filter({ has: page.locator('[data-testid$="-sceneOut"]') });
    const badge = (await choiceCard.locator(".v2-moment-n").textContent())!.trim();
    await page.locator(".v2-new-moment").click();
    await expect(page.getByTestId("moment-add-placement")).toHaveText(TEXT[lang].beforeChoice(badge));
  });

  test(`${lang}: camera numbers use the locale and the aim fields fit the widest value (F9)`, async ({ page }) => {
    await openDemo(page, lang);
    await addAfterFirst(page, "camera");
    const frame = page.getByTestId("camera-frame");
    await expect(frame).toBeVisible();
    const zoom = page.getByTestId("camera-zoom").locator("input.v2-number");
    await zoom.fill(lang === "ru" ? "1,5" : "1.5");
    await zoom.press("Enter");
    await expect(frame).toHaveAttribute("aria-label", lang === "ru" ? /приближение ×1,5/ : /zoom ×1\.5/);
    const aim = page.getByTestId("camera-aim").locator("input");
    const first = aim.nth(0);
    await first.fill(lang === "ru" ? "43,4" : "43.4");
    await first.press("Enter");
    await expect(frame).toHaveAttribute("aria-label", lang === "ru" ? /прицел 43,4%/ : /aim 43\.4%/);
    // The widest value stays inside the field (100,0 / 100.0).
    await first.fill(lang === "ru" ? "100,0" : "100.0");
    await expect.poll(() => first.evaluate((n: HTMLInputElement) => n.scrollWidth <= n.clientWidth)).toBe(true);
    // The percent sign and the next direction icon never overlap (F9, ru at 1280).
    const boxes = await page.getByTestId("camera-aim").locator("em, .camera-aim-dir").evaluateAll((nodes) =>
      nodes.map((node) => {
        const r = node.getBoundingClientRect();
        return { left: r.left, right: r.right, top: r.top, bottom: r.bottom };
      }),
    );
    const overlaps = (a: typeof boxes[number], b: typeof boxes[number]) =>
      a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;
    expect(boxes).toHaveLength(4);
    for (let i = 0; i < boxes.length; i += 1) {
      for (let j = i + 1; j < boxes.length; j += 1) expect(overlaps(boxes[i], boxes[j])).toBe(false);
    }
    await first.press("Escape");
  });
}
