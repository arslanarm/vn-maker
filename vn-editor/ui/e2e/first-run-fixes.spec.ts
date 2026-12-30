import { expect, test, type Page } from "@playwright/test";

// #65765ut8 (qa-first-run-v2): C2 deleting a used, unsaved asset; M7 credits
// without code; D2 the export window in ru with the real size.

const TEXT = {
  en: {
    open: "Open demo project",
    library: "Library",
    problems: /^Problems/,
    project: "Project",
    del: "Delete",
    cancel: "Cancel",
    anyway: "Delete anyway",
    used: "This file is used in 1 place.",
    openMoment: "Open this moment",
    fillCredits: "Fill in credits",
    openFolder: "Open project folder",
    fill: "Fill in a list of files",
    noFile: "The file appears once you write something.",
    unfilled: (n: number) => `Lines still to fill in: ${n}`,
    field: "Credits and licences text",
  },
  ru: {
    open: "Открыть демо-проект",
    library: "Библиотека",
    problems: /^Проблемы/,
    project: "Проект",
    del: "Удалить",
    cancel: "Отмена",
    anyway: "Всё равно удалить",
    used: "Файл используется в 1 месте.",
    openMoment: "Открыть этот момент",
    fillCredits: "Заполнить авторов",
    openFolder: "Открыть папку проекта",
    fill: "Заполнить списком файлов",
    noFile: "Файл появится, когда вы что-нибудь напишете.",
    unfilled: (n: number) => `Не заполнено строк: ${n}`,
    field: "Текст об авторах и лицензиях",
  },
} as const;

async function openDemo(page: Page, locale: "en" | "ru") {
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
}

const issueKinds = (page: Page) =>
  page.evaluate(() => ((window as any).__VN_EDITOR_STORE__.getState().snapshot.issues as Array<{ kind: string }>).map((issue) => issue.kind));

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`C2: deleting a file only unsaved edits use asks first, then Problems shows it with a working fix (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    // A picture the saved project doesn't use (its uses removed and saved),
    // then put into a new background step without saving.
    const asset = "assets/images/bg_hallway.png";
    await page.evaluate(async (path) => {
      const store = (window as any).__VN_EDITOR_STORE__;
      const swap = (p: any, from: string, to: string) => {
        const scenes: any = {};
        for (const [id, scene] of Object.entries<any>(p.scenes)) {
          scenes[id] = { ...scene, steps: scene.steps.map((step: any) => step.asset === from ? { ...step, asset: to } : step) };
        }
        return { ...p, scenes };
      };
      store.getState().mutateProject((p: any) => swap(p, path, "assets/images/bg_rooftop.png"));
      const live = store.getState().snapshot;
      if (JSON.stringify([live.project, live.theme, live.screens]).includes(`"${path}"`)) throw new Error("still used");
      if (!(await store.getState().save())) throw new Error("save failed");
      store.getState().mutateProject((p: any) => {
        const scene = p.scenes.rooftop;
        return { ...p, scenes: { ...p.scenes, rooftop: { ...scene, steps: [...scene.steps, { id: "c2_bg", type: "background", asset: path }] } } };
      });
    }, asset);
    expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().dirty)).toBe(true);

    await page.evaluate((path) => {
      const store = (window as any).__VN_EDITOR_STORE__;
      store.setState({ requestedAsset: path });
      store.getState().setTab("library");
    }, asset);
    const detail = page.getByTestId("library-detail");
    const warning = detail.locator(".reference-warning");
    await detail.getByRole("button", { name: text.del, exact: true }).click();
    // One line with the count from the live store, no list.
    await expect(warning.getByTestId("delete-used-count")).toHaveText(text.used);
    await expect(warning.locator("li")).toHaveCount(0);
    await warning.getByRole("button", { name: text.cancel, exact: true }).click();
    await expect(warning).toHaveCount(0);
    const assetPaths = () => page.evaluate(() => ((window as any).__VN_EDITOR_STORE__.getState().snapshot.assets as Array<{ path: string }>).map((entry) => entry.path));
    expect(await assetPaths()).toContain(asset);

    await detail.getByRole("button", { name: text.del, exact: true }).click();
    const anyway = warning.getByRole("button", { name: text.anyway, exact: true });
    await expect(anyway).toHaveClass(/danger/);
    await expect(anyway).toHaveClass(/strong/);
    await anyway.click();
    await expect.poll(assetPaths).not.toContain(asset);
    // Problems knows at once, without another edit.
    await expect.poll(() => issueKinds(page)).toContain("missing_asset");

    await page.locator(".rail").getByRole("button", { name: text.problems }).click();
    const name = asset.split("/").pop()!;
    const card = page.getByTestId("problem-card").filter({ hasText: name.replace(/\.[^.]+$/, "") }).first();
    await expect(card).toBeVisible();
    const fix = card.getByTestId("problem-action");
    await expect(fix).toHaveText(text.openMoment);
    await fix.click();
    // The fix opens the moment with the missing picture in the inspector.
    const field = page.locator('[data-issue-field="asset"]').filter({ hasText: name }).first();
    await expect(field).toContainText(name);
    expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().sceneId)).toBe("rooftop");

    // Choosing another picture there clears the problem.
    await field.getByRole("button").first().click();
    const dialog = page.getByRole("dialog");
    await dialog.getByRole("option", { name: /bg_rooftop\.png/ }).dblclick();
    await expect(dialog).toBeHidden();
    await expect.poll(() => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps.find((step: any) => step.id === "c2_bg")?.asset)).toBe("assets/images/bg_rooftop.png");
    await expect.poll(() => issueKinds(page)).not.toContain("missing_asset");
  });

  test(`C2: a file the saved project uses but the live one no longer does is deleted without asking (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    const asset = "assets/images/bg_hallway.png";
    // Remove every use of the picture without saving.
    const left = await page.evaluate((path) => {
      const state = (window as any).__VN_EDITOR_STORE__.getState();
      state.mutateProject((p: any) => {
        const scenes: any = {};
        for (const [id, scene] of Object.entries<any>(p.scenes)) {
          scenes[id] = { ...scene, steps: scene.steps.map((step: any) => step.asset === path ? { ...step, asset: "assets/images/bg_rooftop.png" } : step) };
        }
        return { ...p, scenes };
      });
      const now = (window as any).__VN_EDITOR_STORE__.getState().snapshot;
      return JSON.stringify([now.project, now.theme, now.screens]).includes(`"${path}"`);
    }, asset);
    expect(left).toBe(false);
    await page.evaluate((path) => {
      const store = (window as any).__VN_EDITOR_STORE__;
      store.setState({ requestedAsset: path });
      store.getState().setTab("library");
    }, asset);
    const detail = page.getByTestId("library-detail");
    await detail.getByRole("button", { name: text.del, exact: true }).click();
    await expect(detail.locator(".reference-warning")).toHaveCount(0);
    await expect.poll(() => page.evaluate((path) => ((window as any).__VN_EDITOR_STORE__.getState().snapshot.assets as Array<{ path: string }>).some((entry) => entry.path === path), asset)).toBe(false);
  });

  test(`M7: credits without code — Problems button, the field, Fill in, live warning, Undo, Save (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    // The demo has only ASSETS.md: the field edits that file.
    expect(await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.credits.file)).toBe("ASSETS.md");
    expect(await issueKinds(page)).not.toContain("missing_credits");
    expect(await issueKinds(page)).not.toContain("asset_missing_licence");

    await page.locator(".rail").getByRole("button", { name: text.project, exact: true }).click();
    const section = page.getByTestId("project-credits");
    const field = section.getByRole("textbox", { name: text.field });
    await expect(field).toHaveValue(/Demo asset licences/);
    await expect(section.getByText(locale === "ru" ? "«Экраны → Титры»" : "“Screens → Credits”")).toBeVisible();

    // Clearing the field brings the warning back before any save. The demo's
    // files are used, so it is the one that names them (#34vvptaa), not a second.
    await field.fill("");
    await expect(section.getByTestId("credits-no-file")).toHaveText(text.noFile);
    await expect.poll(() => issueKinds(page)).toContain("asset_missing_licence");
    expect(await issueKinds(page)).not.toContain("missing_credits");

    // Problems: the Library first, "Fill in credits" second (no file has a
    // licence, so the text covers them all); it opens the field with focus.
    await page.locator(".rail").getByRole("button", { name: text.problems }).click();
    const card = page.getByTestId("problem-card").filter({ has: page.getByTestId("problem-fill-credits") });
    await expect(card).toHaveCount(1);
    const buttons = card.locator("button.v2-repair");
    await expect(buttons).toHaveCount(2);
    await expect(buttons.nth(0)).toHaveAttribute("data-testid", "problem-action");
    await expect(buttons.nth(1)).toHaveText(text.fillCredits);
    await card.getByTestId("problem-fill-credits").click();
    await expect(field).toBeFocused();

    // Fill in a list of files: one line per file name, never a path.
    await section.getByRole("button", { name: text.fill, exact: true }).click();
    const value = await field.inputValue();
    expect(value).toContain(locale === "ru" ? "bg_rooftop.png — автор: …, лицензия: …" : "bg_rooftop.png — author: …, licence: …");
    expect(value).not.toContain("assets/");
    const lines = value.trim().split("\n").length;
    await expect(section.getByTestId("credits-unfilled")).toHaveText(text.unfilled(lines));
    // Typing clears the warning live, before saving.
    await expect.poll(() => issueKinds(page)).not.toContain("asset_missing_licence");

    // Filling in one line lowers N; Undo brings it back.
    const filled = value.replace(/^(bg_rooftop\.png — )[^\n]*/m, "$1Me, CC0");
    await field.fill(filled);
    await expect(section.getByTestId("credits-unfilled")).toHaveText(text.unfilled(lines - 1));
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().undo());
    await expect(section.getByTestId("credits-unfilled")).toHaveText(text.unfilled(lines));
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().redo());
    await expect(section.getByTestId("credits-unfilled")).toHaveText(text.unfilled(lines - 1));

    // "Fill in" again adds nothing and erases nothing.
    await section.getByRole("button", { name: text.fill, exact: true }).click();
    await expect(field).toHaveValue(filled);

    // Saved with the project, into ASSETS.md (no second file).
    const save = await page.evaluate(async () => {
      const store = (window as any).__VN_EDITOR_STORE__;
      const calls: any[] = [];
      const api = store.getState().api;
      store.setState({ api: { ...api, projectSave: async (req: any) => { calls.push(req); return api.projectSave(req); } } });
      const ok = await store.getState().save();
      store.setState({ api });
      return { ok, credits: calls[0]?.credits, dirty: store.getState().dirty };
    });
    expect(save.ok).toBe(true);
    expect(save.dirty).toBe(false);
    expect(save.credits).toEqual({ file: "ASSETS.md", text: filled });
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().validateNow());
    expect(await issueKinds(page)).not.toContain("missing_credits");
  });

  test(`D2: the export window speaks the steps in the editor's language and shows the written size (${locale})`, async ({ page }) => {
    await openDemo(page, locale);
    await page.getByRole("button", { name: locale === "ru" ? "Экспорт" : "Export", exact: true }).click();
    // No installer has the macOS player: reinstalling is no advice.
    await expect(page.locator(".v2-export-target", { hasText: "macOS" })).toContainText(locale === "ru" ? "Эта версия VN-Maker не экспортирует для macOS." : "This version of VN-Maker can’t export for macOS.");
    await page.getByRole("button", { name: locale === "ru" ? "Выбрать папку…" : "Choose folder…" }).click();
    await page.getByRole("button", { name: locale === "ru" ? "Экспортировать для браузера" : "Export for browser" }).click();
    const progress = page.getByTestId("export-progress");
    const steps = locale === "ru"
      ? ["Чтение проекта", "Проверка истории", "Упаковка файлов", "Сборка версии для браузера", "Экспорт завершён"]
      : ["Reading the project", "Checking the story", "Packing the files", "Building the browser version", "Export finished"];
    await expect(progress.locator("li")).toHaveText(steps);
    // The mock's zip is 3.2 MB (the host measures the real file).
    await expect(page.getByTestId("export-size")).toHaveText(locale === "ru" ? "3,2 МБ" : "3.2 MB");
    // "Credits" is a page in the game now; the file is the authors and licences (#ns9fqdp9).
    await expect(page.getByTestId("export-credits")).toHaveText(locale === "ru" ? "авторы и лицензии: ASSETS.md" : "credits and licences: ASSETS.md");
  });
}
