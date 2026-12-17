import { expect, type Page } from "@playwright/test";

export const mapTransform = (page: Page) =>
  page.locator(".react-flow__viewport").evaluate((element) => getComputedStyle(element).transform);

/** Wait until the map has fitted itself and stopped moving: the viewport has left its initial
 * identity transform (and `from`, when a new fit is expected), every scene is measured, and
 * nothing moves for several frames in a row. */
export async function mapSettled(page: Page, from?: string) {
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

/** Drag a scene card to empty space. Waits for the Map first: a card measured before the first fit
 * has moved by the time the mouse is pressed, and the press then pans the Map instead. The spot is
 * the nearest one where the card touches no other card and no panel, since a drop on a card asks
 * for a connection. */
export async function dragSceneToFreeSpot(page: Page, sceneId: string) {
  await mapSettled(page);
  const path = await page.evaluate((id) => {
    const card = document.querySelector(`[data-testid="scene-node-${id}"]`)!.closest(".react-flow__node")!;
    const rect = card.getBoundingClientRect();
    const map = document.querySelector(".graph-view")!.getBoundingClientRect();
    const taken = [...document.querySelectorAll(".react-flow__node, .map-toolbar, .map-scene-card, .graph-controls, .react-flow__minimap")]
      .filter((element) => element !== card)
      .map((element) => element.getBoundingClientRect());
    const gap = 8;
    const free = (dx: number, dy: number) => {
      const left = rect.left + dx - gap;
      const right = rect.right + dx + gap;
      const top = rect.top + dy - gap;
      const bottom = rect.bottom + dy + gap;
      return (
        left >= map.left && right <= map.right && top >= map.top && bottom <= map.bottom &&
        taken.every((other) => right <= other.left || left >= other.right || bottom <= other.top || top >= other.bottom)
      );
    };
    const from = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const spots: Array<{ dx: number; dy: number }> = [];
    for (let dx = -map.width; dx <= map.width; dx += 20) {
      for (let dy = -map.height; dy <= map.height; dy += 20) {
        // Both coordinates change, and far enough to be a drag rather than a click.
        if (Math.abs(dx) >= 20 && Math.abs(dy) >= 20 && free(dx, dy)) spots.push({ dx, dy });
      }
    }
    spots.sort((a, b) => Math.hypot(a.dx, a.dy) - Math.hypot(b.dx, b.dy));
    return spots[0] ? { from, to: { x: from.x + spots[0].dx, y: from.y + spots[0].dy } } : null;
  }, sceneId);
  if (!path) throw new Error(`no free spot on the map for ${sceneId}`);
  await page.mouse.move(path.from.x, path.from.y);
  await page.mouse.down();
  await page.mouse.move(path.to.x, path.to.y, { steps: 8 });
  await page.mouse.up();
}
