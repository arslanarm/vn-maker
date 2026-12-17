import { expect, test } from "@playwright/test";

test("Problems beside stage: single list, selected card moves stage/strip, details fold, action navigates", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.locator(".add-step select").selectOption("line");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator("header").getByRole("button", { name: /^Problems/ }).click();
  await expect(page.getByTestId("problems-panel")).toBeVisible();
  await expect(page.locator(".problems-tabs")).toHaveCount(0);
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
  await expect(page.getByText("Worth a look")).toBeVisible();

  const card = page.getByTestId("problem-card").filter({ hasText: /be reached from the start/i }).first();
  await expect(card).toBeVisible();
  await card.locator(".v2-problem-main").click();
  await expect(card).toHaveClass(/selected/);
  await expect(page.getByTestId("v2-stage").locator('[data-testid="step-preview"]')).toBeVisible();
  await expect(page.getByTestId("strip-moments")).toBeVisible();
  await expect(page.locator('[data-testid^="moment-warning-"]').first()).toBeVisible();
  await expect(page.getByTestId("details-fold")).toBeVisible();
  await expect(page.getByTestId("details-text")).toContainText("code: unreachable_scene");

  await card.locator('[data-testid="problem-action"]').click();
  await expect(page.getByLabel("Scene title")).toHaveValue("New Scene");
});

test("Problems: empty state says Nothing to fix", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().setRuntimeIssues([]));
  await page.locator("header").getByRole("button", { name: /^Problems/ }).click();
  await page.evaluate(() => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    store.mutateProject((p: any) => ({
      ...p,
      scenes: Object.fromEntries(Object.entries(p.scenes).map(([id, s]: any) => [id, { ...s, exit: { type: "goto", scene: "rooftop" }, steps: s.steps.map((x: any) => x.type === "sound" ? { ...x, asset: "assets/audio/chime.mp3" } : x) }])),
    }));
  });
  await expect(page.getByTestId("problems-empty")).toBeVisible();
  await expect(page.getByTestId("problems-empty")).toHaveText("Nothing to fix");
});

test("Problems: selecting a theme problem keeps Problems open; repair button opens Theme", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const theme = store.snapshot.theme;
    store.updateTheme({ ...theme, dialogue: { ...theme.dialogue, box: { ...theme.dialogue.box, image: "assets/images/missing_theme.png" } } });
    await store.validateNow();
  });
  await page.locator("header").getByRole("button", { name: /^Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /dialogue box uses an image|missing/i }).first();
  await expect(card).toBeVisible();
  await card.locator(".v2-problem-main").click();
  await expect(page.getByTestId("problems-panel")).toBeVisible();
  await expect(card).toHaveClass(/selected/);
  await card.locator('[data-testid="problem-action"]').click();
  await expect(page.getByRole("heading", { name: "Theme", exact: true })).toBeVisible();
});

test("Problems: selection survives an unrelated edit, clears when fixed, and marks belong to the open scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.locator(".add-step select").selectOption("line");
  await page.getByRole("button", { name: "Add step" }).click();
  const newId = await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    return s.sceneId;
  });
  await page.locator("header").getByRole("button", { name: /^Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /be reached from the start/i }).first();
  await card.locator(".v2-problem-main").click();
  await expect(card).toHaveClass(/selected/);
  await expect(page.getByTestId("details-fold")).toBeVisible();
  await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    s.mutateProject((p: any) => ({ ...p, scenes: { ...p.scenes, hallway: { ...p.scenes.hallway, title: "Hallway renamed" } } }));
    return s.validateNow();
  });
  await expect(page.getByTestId("problem-card").filter({ hasText: /be reached from the start/i }).first()).toHaveClass(/selected/);
  await page.evaluate((id) => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    s.deleteScene(id);
    return s.validateNow();
  }, newId);
  await expect(page.getByTestId("problem-card").filter({ hasText: /be reached from the start/i })).toHaveCount(0);
  await expect(page.getByTestId("details-fold")).toHaveCount(0);
  await expect(page.locator('[data-testid^="moment-warning-"]')).toHaveCount(0);
  await page.locator(".rail").getByRole("button", { name: "Scenes" }).click();
  await page.getByRole("button", { name: /Rooftop/ }).click();
  await expect(page.locator('[data-testid^="moment-warning-"]')).toHaveCount(0);
});

test("Problems: an exit problem selects and marks the last moment", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(async () => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    s.mutateProject((p: any) => ({ ...p, scenes: { ...p.scenes, talk: { ...p.scenes.talk, exit: { type: "goto", scene: "missing" } } } }));
    await s.validateNow();
  });
  await page.locator("header").getByRole("button", { name: /^Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /missing scene “missing”/ }).first();
  await expect(card).toBeVisible();
  await card.locator(".v2-problem-main").click();
  const cards = page.locator(".v2-moment-card");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  await expect(cards.nth(count - 1)).toHaveClass(/active/);
  await expect(cards.nth(count - 1).locator(".v2-moment-warn")).toBeVisible();
});
