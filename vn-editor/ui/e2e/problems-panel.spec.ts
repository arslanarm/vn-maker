import { expect, test } from "@playwright/test";
test.use({ permissions: ["clipboard-read", "clipboard-write"] });

test("Problems beside stage: single list, selected card moves stage/strip, details fold, action navigates", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.locator(".add-step select").selectOption("line");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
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
  await expect(page.getByTestId("details-fold")).not.toHaveAttribute("open", "");
  await expect(page.getByTestId("details-text")).toContainText("code: unreachable_scene");
  await page.getByTestId("details-fold").locator("summary").click();
  await page.getByTestId("details-copy").click();
  const copied = await page.evaluate(() => navigator.clipboard.readText());
  expect(copied).toContain("code: unreachable_scene");

  await card.locator('[data-testid="problem-action"]').click();
  await expect(page.getByLabel("Scene title")).toHaveValue("New Scene");
});

test("Problems: empty state says Nothing to fix", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState().setRuntimeIssues([]));
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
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
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /dialogue box uses an image|missing/i }).first();
  await expect(card).toBeVisible();
  await card.locator(".v2-problem-main").click();
  await expect(page.getByTestId("problems-panel")).toBeVisible();
  await expect(card).toHaveClass(/selected/);
  await card.locator('[data-testid="problem-action"]').click();
  await expect(page.getByTestId("v2-inspector").or(page.getByTestId("v2-all-settings"))).toBeVisible();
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
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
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
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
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
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /missing scene “missing”/ }).first();
  await expect(card).toBeVisible();
  await card.locator(".v2-problem-main").click();
  const cards = page.locator(".v2-moment-card");
  const count = await cards.count();
  expect(count).toBeGreaterThan(0);
  await expect(cards.nth(count - 1)).toHaveClass(/active/);
  await expect(cards.nth(count - 1).locator(".v2-moment-warn")).toBeVisible();
});

test("Problems: missing picture red frame button is clickable; missing sound is separate and has no red frame", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(async () => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__;
    store.getState().mutateProject((p: any) => {
      const scene = p.scenes.rooftop;
      return { ...p, scenes: { ...p.scenes, rooftop: { ...scene, steps: [
        ...scene.steps,
        { id: "bad_bg", type: "background", asset: "assets/images/missing_bg.png" },
        { id: "bad_snd", type: "sound", asset: "assets/audio/missing_sound.ogg" },
      ] } } };
    });
    // Let the debounced validation settle first, then append the two issues to
    // the fresh snapshot; a late validation must not replace them mid-click.
    await store.getState().validateNow();
    const current = store.getState();
    const steps = current.snapshot.project.scenes.rooftop.steps;
    const bgIndex = steps.findIndex((x: any) => x.id === "bad_bg");
    const sndIndex = steps.findIndex((x: any) => x.id === "bad_snd");
    current.addIssues([
      { severity: "error", kind: "missing_asset", scene: "rooftop", step: bgIndex, field: "asset", message: "missing bg", params: { asset: "assets/images/missing_bg.png" }, target: { kind: "story_field", sceneId: "rooftop", stepIndex: bgIndex, field: "asset" } },
      { severity: "error", kind: "missing_asset", scene: "rooftop", step: sndIndex, field: "asset", message: "missing sound", params: { asset: "assets/audio/missing_sound.ogg" }, target: { kind: "story_field", sceneId: "rooftop", stepIndex: sndIndex, field: "asset" } },
    ]);
  });
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const cards = page.getByTestId("problem-card");
  const bg = cards.filter({ hasText: /missing_bg/ }).first();
  const sound = cards.filter({ hasText: /missing_sound/ }).first();
  await expect(bg).toContainText("Players would see a black screen.");
  const bgMain = (await bg.locator(".v2-problem-main").textContent()) ?? "";
  expect(bgMain).not.toMatch(/assets\/|missing_asset|theme_value/);
  await expect(sound).toContainText("Players won’t hear this sound.");
  await sound.locator(".v2-problem-main").click();
  await expect(page.getByTestId("stage-problem")).toHaveClass(/plain/);
  await expect(page.getByTestId("stage-problem")).toContainText("Players won’t hear this sound.");
  await bg.locator(".v2-problem-main").click();
  const stage = page.getByTestId("stage-problem");
  await expect(stage).toContainText("The background picture is missing");
  await expect(stage).toContainText("missing_bg.png");
  await stage.locator("button").click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Rooftop");
});

test("Problems: selecting an unreachable scene shows scene name only and selects moment 1", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.locator(".add-step select").selectOption("line");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /be reached from the start/i }).first();
  await expect(card).not.toContainText(/moment/i);
  await card.locator(".v2-problem-main").click();
  await expect(page.getByTestId("moment-0")).toHaveClass(/active/);
  await expect(page.getByTestId("moment-0").locator(".v2-moment-warn")).toBeVisible();
});

test("Problems: missing theme sound says sound and has no red frame", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    s.addIssues([{ severity: "warning", kind: "theme_missing_asset", scene: null, step: null, field: "dialogue.box.sounds.click", message: "missing sound", params: { asset: "assets/audio/click.ogg" }, target: { kind: "none", reason: "global" } }]);
  });
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /click\.ogg/ }).first();
  await expect(card).toBeVisible();
  await expect(card).toContainText("Players won’t hear this sound.");
  await expect(card).not.toContainText("picture");
  await card.locator(".v2-problem-main").click();
  await expect(page.getByTestId("stage-problem")).toHaveClass(/plain/);
  await expect(page.getByTestId("stage-problem")).toContainText("Players won’t hear this sound.");
});

test("Problems: open error retranslates en↔ru without losing selection", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();
  await page.locator(".add-step select").selectOption("line");
  await page.getByRole("button", { name: "Add step" }).click();
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const card = page.getByTestId("problem-card").filter({ hasText: /be reached from the start/i }).first();
  await card.locator(".v2-problem-main").click();
  await expect(card).toHaveClass(/selected/);
  const before = await card.locator(".v2-problem-main").textContent();
  await page.getByTestId("language-switch").selectOption("ru");
  await expect(page.getByTestId("problem-card").filter({ hasText: /нельзя достичь/ }).first()).toHaveClass(/selected/);
  await expect(page.getByTestId("problem-card").filter({ hasText: /нельзя достичь/ }).first().locator(".v2-problem-main")).not.toHaveText(before ?? "");
  await page.getByTestId("language-switch").selectOption("en");
  await expect(page.getByTestId("problem-card").filter({ hasText: /be reached from the start/i }).first()).toHaveClass(/selected/);
});

test("Problems: missing asset main text has no raw asset paths or stable codes", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
  await page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    s.addIssues([{ severity: "error", kind: "missing_asset", scene: "rooftop", step: 0, field: "asset", message: "missing asset", params: { asset: "assets/images/gone_pic.png" }, target: { kind: "story_field", sceneId: "rooftop", stepIndex: 0, field: "asset" } }]);
  });
  await page.locator(".rail").getByRole("button", { name: /Problems/ }).click();
  const main = page.getByTestId("problem-card").filter({ hasText: /gone_pic/ }).locator(".v2-problem-main");
  const text = (await main.textContent()) ?? "";
  expect(text).not.toMatch(/assets\/|missing_asset|theme_value|field/);
});
