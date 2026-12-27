import { expect, type Page } from "@playwright/test";

const FRAME = 'iframe[title="player-preview"]';

/**
 * Makes an edit of the theme on the Screens tab and waits until the preview
 * shows it, so that a place measured in the preview is still right for a click.
 *
 * An edit reaches the preview twice: the loaded player takes the new theme in
 * place, and about 0.3 s later a new player is loaded, which starts without the
 * theme and gets it once it is ready. Neither the saved project nor
 * `data-preview-ready="1"` (it can belong to the old player) says that this is
 * over. The new address, a ready player and its first swap do.
 */
export async function editInPreview(page: Page, edit: () => Promise<unknown>) {
  const frame = page.locator(FRAME);
  const before = (await frame.getAttribute("src"))!;
  await edit();
  await expect(frame).not.toHaveAttribute("src", before);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");
  await expect(frame).not.toHaveAttribute("data-preview-swaps", "0");
  // The swap is a message to the player. Messages arrive in order, so once a
  // later one is there, the theme has been taken too.
  await frame.evaluate((node: HTMLIFrameElement) =>
    new Promise<void>((resolve) => {
      const player = node.contentWindow!;
      const token = `e2e-swap-taken-${performance.now()}`;
      player.addEventListener("message", function taken(event) {
        if (event.data !== token) return;
        player.removeEventListener("message", taken);
        resolve();
      });
      player.postMessage(token, "*");
    }),
  );
}

type SaveSlice = { saveCount: number; saving: boolean };
const saveSlice = (page: Page) =>
  page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => SaveSlice } }).__VN_EDITOR_STORE__.getState();
    return { saveCount: state.saveCount, saving: state.saving };
  });

/**
 * Runs `save` (the Save button, Ctrl+S…) and waits until exactly that save is
 * done. A save shows no banner (#xxy9c2rp); the status bar says "Saved", but it
 * said so before the edit too, so the store's save count tells this save apart.
 */
export async function saveAndWait(page: Page, save: () => Promise<unknown>) {
  const before = (await saveSlice(page)).saveCount;
  await save();
  await expect.poll(async () => {
    const slice = await saveSlice(page);
    return slice.saveCount > before && !slice.saving;
  }).toBe(true);
  await expect(page.getByTestId("save-status")).toHaveText(/^(Saved|Сохранено)$/);
}
