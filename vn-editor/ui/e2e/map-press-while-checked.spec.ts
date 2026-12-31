import { expect, test } from "@playwright/test";
import { mapSettled } from "./map";

// A moment after every edit the project check answers and the Map redraws its cards. A press on a
// card at that very moment used to take the whole editor down: the arrows' names asked for one
// redraw after another, ahead of the cards' (React's "Maximum update depth exceeded").
// The check's answer and the press are put into one task here, so the moment is hit every time.

for (const press of [["mousedown"], ["click"], ["mousedown", "mouseup", "click"]]) {
  test(`the editor stays when a card gets ${press.join(", ")} while the check's answer is being drawn`, async ({ page }) => {
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto("/");
    await page.getByRole("button", { name: "Open demo project" }).click();
    await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
    const card = page.getByTestId("scene-node-hallway");
    await expect(card).toBeVisible();
    // The names of the arrows are what asked for the redraws.
    await expect(page.locator("[data-edge-label]").first()).toBeVisible();
    await mapSettled(page);

    await card.evaluate(async (element, events) => {
      type Store = {
        getState: () => { snapshot: { issues: unknown[] } };
        setState: (next: { snapshot: { issues: unknown[] } }) => void;
      };
      const store = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__;
      const { snapshot } = store.getState();
      const box = element.getBoundingClientRect();
      store.setState({ snapshot: { ...snapshot, issues: [...snapshot.issues] } });
      // Microtasks only: React has taken the answer in, its redraw of the cards still waits.
      for (let turn = 0; turn < 10; turn += 1) await Promise.resolve();
      for (const type of events) {
        element.dispatchEvent(new MouseEvent(type, {
          bubbles: true, cancelable: true, view: window, button: 0, buttons: type === "mousedown" ? 1 : 0,
          clientX: box.x + box.width / 2, clientY: box.y + box.height / 2,
        }));
      }
    }, press);

    await mapSettled(page);
    await expect(card).toBeVisible();
    expect(errors).toEqual([]);
    // And the Map still works.
    await page.mouse.up();
    await page.getByTestId("scene-node-talk").click();
    await expect.poll(() => page.evaluate(() =>
      (window as unknown as { __VN_EDITOR_STORE__: { getState: () => { sceneId: string | null } } }).__VN_EDITOR_STORE__.getState().sceneId)).toBe("talk");
  });
}
