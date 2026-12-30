import { expect, test, type Page } from "@playwright/test";
import { selectStepByText, typeLineOnStage } from "./v2";

async function openDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.locator(".v2-shell")).toBeVisible();
}

/** The project without the variables its scenes use: the preview cannot run. */
const breakProject = (page: Page, ids: string[]) =>
  page.evaluate((gone) => {
    const { mutateProject } = (window as any).__VN_EDITOR_STORE__.getState();
    mutateProject((project: any) => ({ ...project, meta: { ...project.meta, variables: project.meta.variables.filter((item: any) => !gone.includes(item.id)) } }));
  }, ids);

const undo = (page: Page) => page.getByRole("button", { name: "Undo", exact: true }).click();
const redo = (page: Page) => page.getByRole("button", { name: "Redo", exact: true }).click();

for (const { tab, notice } of [
  { tab: "Project", notice: "screen-preview-error" },
  { tab: "Screens", notice: "screen-preview-error" },
  { tab: "Scenes", notice: "preview-error" },
]) {
  test(`the red line goes with Undo and comes back with Redo (${tab}, #7auctwe3)`, async ({ page }) => {
    await openDemo(page);
    if (tab !== "Scenes") await page.getByRole("button", { name: tab, exact: true }).click();
    const frame = page.locator(tab === "Scenes" ? 'iframe[data-testid="preview-frame"]' : 'iframe[title="player-preview"]');
    await expect(frame).toHaveAttribute(tab === "Scenes" ? "data-still-settled" : "data-preview-ready", "1");
    const line = page.getByTestId(notice);
    if (tab === "Project") {
      await page.getByRole("button", { name: /Delete variable.*met_anna/ }).click();
      await page.getByTestId("confirm-accept").click();
    } else await breakProject(page, ["met_anna"]);
    await expect(line).toBeVisible();
    await undo(page);
    await expect(line).toHaveCount(0);
    await redo(page);
    await expect(line).toBeVisible();
    await undo(page);
    await expect(line).toHaveCount(0);
    await expect(frame).toHaveAttribute(tab === "Scenes" ? "data-still-settled" : "data-preview-ready", "1");
  });
}

test("a player that takes no more edits in place is reloaded without a red flash (#7auctwe3)", async ({ page }) => {
  await page.addInitScript(() => {
    localStorage.setItem("vn-mock-swap-limit", "2");
    (window as any).__redLines = 0;
    new MutationObserver((records) => {
      for (const record of records) for (const node of record.addedNodes)
        if (node instanceof Element && (node.matches('[data-testid="preview-error"]') || node.querySelector('[data-testid="preview-error"]'))) (window as any).__redLines += 1;
    }).observe(document, { childList: true, subtree: true });
  });
  await openDemo(page);
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await selectStepByText(page, "Nice");
  const frame = page.locator('iframe[data-testid="preview-frame"]');
  await expect(frame).toHaveAttribute("data-still-settled", "1");
  await frame.evaluate((node) => { (node as HTMLElement).dataset.first = "1"; });
  await typeLineOnStage(page, "One");
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  for (const text of ["Two", "Three", "Four", "Five", "Six"]) {
    await page.evaluate((words) => {
      const { sceneId, mutateProject } = (window as any).__VN_EDITOR_STORE__.getState();
      mutateProject((project: any) => ({
        ...project,
        scenes: { ...project.scenes, [sceneId]: { ...project.scenes[sceneId], steps: project.scenes[sceneId].steps.map((step: any) => (step.type === "line" ? { ...step, text: words } : step)) } },
      }));
    }, text);
    await expect(player.locator("#still-line")).toContainText(text);
  }
  // It was reloaded on the way, and never said so.
  await expect(page.locator("iframe[data-first]")).toHaveCount(0);
  expect(await page.evaluate(() => (window as any).__redLines)).toBe(0);
});
