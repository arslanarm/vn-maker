// #4nnjevcw (QA F1): a zone drawn on the stage while a camera step has zoomed
// in is stored in picture coordinates (`spec/hotspots`), so the game, which
// passes zones through the camera, shows it where it was drawn. Each runs in
// English and Russian.
import { expect, test, type Page } from "@playwright/test";
import { addStep } from "./v2";
import { readFileSync } from "node:fs";

type Lang = "en" | "ru";
const LANGS: Lang[] = ["en", "ru"];
const OPEN = { en: "Open demo project", ru: "Открыть демо-проект" } as const;

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
// The shared vector (also checked by vn-player's Rust test): camera ×1.48
// aimed at x 0.7, which the player clamps to keep the view on the picture.
// The demo's 16:9 picture on the 16:9 stage maps like the vector's.
type Vector = { name: string; camera: { zoom: number; x: number; y: number }; frame_rect: { x: number; y: number; w: number; h: number }; picture_rect: { x: number; y: number; w: number; h: number } };
const vectors = JSON.parse(readFileSync(new URL("../src/visual/zone-camera-vectors.json", import.meta.url), "utf8")) as { cases: Vector[] };
const VECTOR = vectors.cases.find((item) => item.name === "16:9 frame")!;
const CAMERA = VECTOR.camera;
const DRAWN = { x1: VECTOR.frame_rect.x, y1: VECTOR.frame_rect.y, x2: VECTOR.frame_rect.x + VECTOR.frame_rect.w, y2: VECTOR.frame_rect.y + VECTOR.frame_rect.h };

const steps = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps as any[]);

async function zoomedHotspots(page: Page, lang: Lang) {
  await page.goto("/");
  if (lang === "ru") await page.getByTestId("language-switch").selectOption("ru");
  await page.getByRole("button", { name: OPEN[lang] }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "camera");
  await page.evaluate((camera) => {
    const store = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    const scene = store.snapshot.project.scenes.rooftop;
    const index = scene.steps.findIndex((step: { type: string }) => step.type === "camera");
    store.updateStep("rooftop", index, { ...scene.steps[index], ...camera, duration_ms: 0 });
  }, CAMERA);
  await expect.poll(async () => (await steps(page)).find((step) => step.type === "camera")?.zoom).toBe(CAMERA.zoom);
  await addStep(page, "hotspots");
}

for (const lang of LANGS) {
  test(`${lang}: a zone drawn under a camera zoom is stored on the picture and the game hits it where it was drawn`, async ({ page }) => {
    await zoomedHotspots(page, lang);
    await page.getByTestId("hotspot-tool-rect").click();
    const overlay = page.getByTestId("hotspot-edit-overlay");
    await expect(overlay).toHaveAttribute("data-tool", "rect");
    await expect(overlay).toHaveAttribute("data-zone-space", "ready");
    await overlay.evaluate((el, drawn) => {
      const r = el.getBoundingClientRect();
      const pt = (fx: number, fy: number) => ({ clientX: r.left + r.width * fx, clientY: r.top + r.height * fy, bubbles: true, pointerId: 1 });
      el.dispatchEvent(new PointerEvent("pointerdown", pt(drawn.x1, drawn.y1)));
      window.dispatchEvent(new PointerEvent("pointermove", pt(drawn.x2, drawn.y2)));
      window.dispatchEvent(new PointerEvent("pointerup", pt(drawn.x2, drawn.y2)));
    }, DRAWN);

    // Stored: the picture rect under the drawn frame rect.
    const zone = async () => (await steps(page)).find((step) => step.type === "hotspots")?.hotspots?.[0]?.area ?? null;
    await expect.poll(zone).not.toBeNull();
    const area = await zone();
    expect(area.kind).toBe("rect");
    for (const key of ["x", "y", "w", "h"] as const) expect(Math.abs(area[key] - VECTOR.picture_rect[key])).toBeLessThan(0.005);

    // The stage keeps showing it where it was drawn.
    const shape = overlay.locator("rect.hotspot-shape").first();
    await expect.poll(async () => Number(await shape.getAttribute("x"))).toBeCloseTo(DRAWN.x1, 2);
    expect(Number(await shape.getAttribute("width"))).toBeCloseTo(DRAWN.x2 - DRAWN.x1, 2);

    // The game (mock player, zones through the camera) hits it there too.
    await page.getByTestId("hotspot-tool-player").click();
    await expect(page.getByTestId("hotspot-tool-player")).toHaveAttribute("aria-pressed", "true");
    const player = page.frameLocator('iframe[data-testid="preview-frame"]');
    const hotspot = player.locator('[data-hotspot="hotspot_1"]');
    await expect(hotspot).toBeVisible({ timeout: 8000 });
    const stage = await overlay.boundingBox();
    const shown = await hotspot.boundingBox();
    if (!stage || !shown) throw new Error("no stage or hotspot box");
    expect(Math.abs((shown.x - stage.x) / stage.width - DRAWN.x1)).toBeLessThan(0.01);
    expect(Math.abs((shown.y - stage.y) / stage.height - DRAWN.y1)).toBeLessThan(0.01);
    expect(Math.abs(shown.width / stage.width - (DRAWN.x2 - DRAWN.x1))).toBeLessThan(0.01);
    await page.mouse.click(stage.x + stage.width * (DRAWN.x1 + DRAWN.x2) / 2, stage.y + stage.height * (DRAWN.y1 + DRAWN.y2) / 2);
    await expect(hotspot).toHaveClass(/visited/);
  });
}

