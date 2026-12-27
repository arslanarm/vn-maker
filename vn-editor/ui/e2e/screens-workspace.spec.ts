import { expect, test } from "@playwright/test";
import { openAllSettingsFor, themeAt } from "./design";

test("Screens workspace switches preview screens, state and reloads on theme edit", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByRole("button", { name: "Design", exact: true })).toBeVisible();
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  // Switching preview screens, states and sizes stores nothing. The colour
  // edit below is an unsaved edit, so its crash-recovery copy is the only key
  // that may appear (spec/editor-undo-autosave); it is checked on its own.
  const storage = () => page.evaluate(() =>
    Object.fromEntries(Object.keys(localStorage).sort()
      .filter((key) => !key.startsWith("vn-editor-recovery:"))
      .map((key) => [key, localStorage.getItem(key)])),
  );
  const storageBefore = await storage();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(page.getByText("Mock preview — the real player runs in the desktop app")).toBeVisible();
  await expect(frame).toHaveAttribute("src", /screen=title/);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");

  await page.getByTestId("strip-card-settings").click();
  await expect(frame).toHaveAttribute("src", /screen=settings/);
  await page.getByTestId("strip-card-load").click();
  await expect(frame).toHaveAttribute("src", /screen=load/);
  await page.getByTestId("strip-card-game").click();
  // v2: the "Show it with" strip under the screen cards picks the in-game state.
  await expect(page.getByTestId("show-it-with").locator('[data-testid^="show-with-"]')).toHaveCount(7);
  for (const state of ["normal", "choice", "end", "no_quicksave", "empty_backlog", "nothing_to_skip", "toast"]) {
    await page.getByTestId(`show-with-${state}`).click();
    await expect(frame).toHaveAttribute("src", new RegExp(`screen=game&state=${state}`));
  }
  for (const screen of ["pause", "backlog"]) {
    await page.getByTestId(`strip-card-${screen}`).click();
    await expect(frame).toHaveAttribute("src", new RegExp(`screen=${screen}`));
  }
  await page.getByTestId("strip-card-game").click();
  await page.getByTestId("show-with-no_quicksave").click();
  await expect(frame).toHaveAttribute("src", /screen=game&state=no_quicksave/);
  // The window sizes come back when they are real (#rsgdsygx).
  await expect(page.getByRole("button", { name: /^\d+×\d+$/ })).toHaveCount(0);

  const before = await frame.getAttribute("src");
  const all = await openAllSettingsFor(page, "game.dialogue.box");
  await all.getByTestId("all-setting-dialogue.box.color").locator('input[type="color"]').fill("#ff0000");
  await expect.poll(() => themeAt(page, "dialogue.box.color")).toBe("#ff0000");
  await expect(frame).not.toHaveAttribute("src", before ?? "");
  await expect(frame).toHaveAttribute("src", /screen=game&state=no_quicksave/);

  // The recovery copy lands a moment after the edit; wait for it so the
  // check is the same whether the run is quick or slow.
  await expect.poll(() => page.evaluate(() => localStorage.getItem("vn-editor-recovery:demo")), { timeout: 10000 }).not.toBeNull();
  expect(await storage()).toEqual(storageBefore);
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
});

test("Title and Settings menu previews stay visible after switching cards", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const frame = page.locator('iframe[title="player-preview"]');
  const drawn = async (screen: string, heading: string) => {
    await expect(frame).toHaveAttribute("data-preview-screen", screen);
    await expect(frame).toHaveAttribute("data-preview-ready", "1");
    await expect(frame.contentFrame().getByRole("heading", { name: heading })).toBeVisible();
  };
  await drawn("title", "Крыша");
  await page.getByTestId("strip-card-settings").click();
  // The heading is the theme's word, the game's language (#3fcvdj2a).
  await drawn("settings", "Настройки");
  await page.getByTestId("strip-card-title").click();
  await drawn("title", "Крыша");
  await page.getByTestId("strip-card-settings").click();
  await drawn("settings", "Настройки");
  await expect(page.getByTestId("screen-preview-error")).toHaveCount(0);
});

test("In-game preview shows a plain message for an unreachable state", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          mutateProject: (
            mutator: (project: {
              scenes: Record<string, {
                steps: Array<{ type: string }>;
                exit: { type: string };
              }>;
            }) => unknown,
          ) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((project) => ({
      ...project,
      scenes: Object.fromEntries(
        Object.entries(project.scenes).map(([id, scene]) => [
          id,
          {
            ...scene,
            steps: scene.steps.filter((step) => step.type !== "choice"),
            exit: scene.exit.type === "choice" ? { type: "end" } : scene.exit,
          },
        ]),
      ),
    }));
  });
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("strip-card-game").click();
  await page.getByTestId("show-with-choice").click();
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(frame).toHaveAttribute("src", /screen=game&state=choice/);
  await expect(frame.contentFrame().getByText("This project has no choice to preview")).toBeVisible();
});
