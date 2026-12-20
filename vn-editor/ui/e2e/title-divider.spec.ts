// #gcqrk45y: the title screen's divider line is a theme setting. Click it on
// the Title stage, hide it with "Show", then show and recolour it. Each runs
// in English and Russian.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];

const words = {
  en: { open: "Open demo project", screens: "Screens", owner: "Divider line", show: "Show" },
  ru: { open: "Открыть демо-проект", screens: "Экраны", owner: "Разделительная линия", show: "Показывать" },
} as const;

type Store = { getState: () => { snapshot: { theme: any } } };

const divider = (page: Page) =>
  page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().snapshot.theme?.title?.divider ?? null);

const line = (page: Page) => page.frameLocator('iframe[title="player-preview"]').locator("#mock-title-divider");

async function openTitle(page: Page, lang: Lang) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.getByRole("button", { name: words[lang].screens, exact: true }).click();
  await expect(page.getByTestId("v2-design-panel")).toBeVisible();
  await expect(page.locator('iframe[title="player-preview"]')).toHaveAttribute("data-preview-ready", "1");
}

for (const lang of LANGS) {
  test(`${lang}: the title divider line is picked on the stage, hidden and recoloured`, async ({ page }) => {
    await openTitle(page, lang);
    // The demo keeps the line older players drew: no divider in theme.json.
    expect(await divider(page)).toBeNull();
    await expect(line(page)).toHaveAttribute("data-shown", "1");
    await expect(line(page)).toHaveAttribute("data-color", "#4664a0");

    // The line is 2 px, so its click target is 12 px around it: a click 5
    // reference px above its centre (28 % down the stage) opens its inspector.
    const overlay = page.getByTestId("visual-overlay");
    await expect(overlay).toHaveAttribute("data-visual-supported", "1", { timeout: 15_000 });
    const box = await overlay.boundingBox();
    if (!box) throw new Error("visual overlay has no box");
    const px = box.height / 720;
    const centre = box.y + box.height * 0.28 + 1 * px;
    // Hovering 5 px above already finds the line (`hit_rect`), but the hover
    // frame is drawn on the line itself (`rect`), like the selection frame.
    await page.mouse.move(box.x + box.width * 0.05, centre - 5 * px);
    const hover = page.getByTestId("visual-outline-hover");
    await expect(hover).toHaveAttribute("data-visual-element-id", "title.divider");
    const hovered = await hover.boundingBox();
    if (!hovered) throw new Error("hover frame has no box");
    await page.mouse.click(box.x + box.width * 0.05, centre - 5 * px);
    const inspector = page.getByTestId("v2-inspector");
    await expect(inspector).toHaveAttribute("data-owner", "title.divider");
    await expect(inspector).toContainText(words[lang].owner);
    // The selection frame outlines the drawn line, not the click target.
    const frame = page.getByTestId("visual-outline-selected");
    await expect(frame).toHaveAttribute("data-visual-element-id", "title.divider");
    const framed = await frame.boundingBox();
    if (!framed) throw new Error("selection frame has no box");
    expect(Math.abs(framed.y - (centre - px))).toBeLessThan(1.5);
    // (at least its 2 px CSS border twice; well under the 12 px target)
    expect(framed.height).toBeLessThan(Math.max(4.5, 12 * px * 0.6));
    // Same line; only the borders differ (hover 1 px, selection 2 px, border-box).
    expect(Math.abs(hovered.height - framed.height)).toBeLessThanOrEqual(2);
    expect(Math.abs(hovered.y - framed.y)).toBeLessThanOrEqual(2);
    expect(hovered.height).toBeLessThan(12 * px * 0.6);

    // "Show" shows what the game draws; a click stores the choice.
    const show = inspector.getByTestId("inspector-setting-title.divider.enabled").getByRole("switch", { name: words[lang].show });
    await expect(show).toHaveAttribute("aria-checked", "true");
    await show.click();
    await expect.poll(() => divider(page)).toMatchObject({ enabled: false });
    await expect(show).toHaveAttribute("aria-checked", "false");
    await expect(line(page)).toHaveAttribute("data-shown", "0");

    // Shown again and recoloured.
    await show.click();
    await expect.poll(() => divider(page)).toMatchObject({ enabled: true });
    await inspector.getByTestId("inspector-setting-title.divider.color").locator('input[type="color"]').fill("#ff3366");
    await expect.poll(() => divider(page)).toMatchObject({ enabled: true, color: "#ff3366" });
    await expect(line(page)).toHaveAttribute("data-shown", "1");
    await expect(line(page)).toHaveAttribute("data-color", "#ff3366");
  });
}
