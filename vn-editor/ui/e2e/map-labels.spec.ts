import { expect, test, type Page } from "./test";
import { mapSettled } from "./map";

// Which answer goes with which arrow is seen at once (#8w93cge4).

const LONG = "Climb up to the rooftop and watch the lights";

async function openMap(page: Page, options: { text: string; target: string }[]) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as any).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate((answers) => {
    (window as any).__VN_EDITOR_STORE__.getState().mutateProject((project: any) => ({
      ...project,
      scenes: Object.fromEntries(Object.entries(project.scenes).map(([id, scene]: [string, any]) => [id, {
        ...scene,
        graph_pos: { x: 0, y: 0 },
        ...(id === project.meta.start_scene ? { exit: { type: "choice", options: answers } } : {}),
      }])),
    }));
  }, options);
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.locator(".graph-edge-label").filter({ hasText: options[0].text })).toBeVisible();
  // A name measured before the Map has fitted itself is somewhere else a moment later.
  await mapSettled(page);
}
const boxOf = async (page: Page, text: string) => (await page.locator(".graph-edge-label").filter({ hasText: text }).boundingBox())!;
const apart = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x + a.width <= b.x || b.x + b.width <= a.x || a.y + a.height <= b.y || b.y + b.height <= a.y;

test("answers to one scene stand apart, and a long one is read whole under the pointer", async ({ page }) => {
  await openMap(page, [{ text: LONG, target: "talk" }, { text: "Stay here", target: "talk" }]);
  await expect.poll(async () => apart(await boxOf(page, LONG), await boxOf(page, "Stay here"))).toBe(true);
  const label = page.locator(".graph-edge-label").filter({ hasText: LONG });
  const text = label.locator(".graph-edge-text");
  const cut = () => text.evaluate((node) => node.scrollWidth > node.clientWidth);
  expect(await cut()).toBe(true);
  const box = (await label.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await expect(label).toHaveClass(/ lit/);
  expect(await cut()).toBe(false);
  await expect(page.locator(".react-flow__edge-path.lit")).toHaveCount(1);
  await page.mouse.move(5, 400);
  await expect(page.locator(".graph-edge-label.lit")).toHaveCount(0);
});

test("answers to two scenes stand on their own arrows", async ({ page }) => {
  await openMap(page, [{ text: "Say hello", target: "talk" }, { text: "Leave", target: "hallway" }]);
  for (const [text, target] of [["Say hello", "talk"], ["Leave", "hallway"]]) {
    // The nearest arrow to the middle of the name is the one that leads there.
    await expect.poll(() => page.evaluate(([words]) => {
      const label = [...document.querySelectorAll<HTMLElement>(".graph-edge-label")].find((node) => node.textContent!.startsWith(words))!;
      const box = label.getBoundingClientRect();
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      let best = { id: "", away: Infinity };
      document.querySelectorAll<SVGPathElement>(".react-flow__edge-path").forEach((path) => {
        const matrix = path.getScreenCTM()!;
        for (let i = 0; i <= 60; i += 1) {
          const at = path.getPointAtLength((path.getTotalLength() * i) / 60).matrixTransform(matrix);
          const away = Math.hypot(at.x - x, at.y - y);
          if (away < best.away) best = { id: path.id, away };
        }
      });
      return `${best.id === label.dataset.edgeLabel}`;
    }, [text, target])).toBe("true");
  }
});
