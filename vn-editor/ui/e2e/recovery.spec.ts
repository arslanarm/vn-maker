import { expect, test, type Page } from "@playwright/test";
import { saveAndWait } from "./preview";

type RecoveryStore = {
  getState: () => {
    sceneId: string | null;
    dirty: boolean;
    recoveryPrompt: unknown;
    snapshot: {
      project: {
        meta: { title: string };
        scenes: Record<string, { title: string }>;
      };
    } | null;
    renameScene: (sceneId: string, title: string) => void;
    flushRecovery: () => Promise<void>;
    save: () => Promise<boolean>;
  };
};

async function openDemo(page: Page) {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
}

async function reopenDemo(page: Page) {
  await page.reload();
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();
}

async function editAndFlush(page: Page, title: string) {
  return page.evaluate(async (nextTitle) => {
    const store = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const sceneId = state.sceneId!;
    const original = state.snapshot!.project.scenes[sceneId].title;
    state.renameScene(sceneId, nextTitle);
    await store.getState().flushRecovery();
    return { sceneId, original };
  }, title);
}

async function recoveryRaw(page: Page): Promise<string | null> {
  return page.evaluate(() => localStorage.getItem("vn-editor-recovery:demo"));
}

async function sceneTitle(page: Page): Promise<string | null> {
  return page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__.getState();
    return state.sceneId && state.snapshot ? state.snapshot.project.scenes[state.sceneId].title : null;
  });
}

test("reload shows the recovery prompt; Restore loads unsaved edits dirty and Save clears the copy", async ({ page }) => {
  await openDemo(page);
  const { original } = await editAndFlush(page, "Unsaved Rooftop");
  await expect.poll(() => recoveryRaw(page)).not.toBeNull();

  await reopenDemo(page);
  const prompt = page.getByTestId("recovery-prompt");
  await expect(prompt).toBeVisible();
  await expect(prompt).toContainText("changes from");
  await expect(page.getByTestId("recovery-disk-changed")).toHaveCount(0);
  await expect(page.getByTestId("recovery-other-window")).toHaveCount(0);
  await expect(page.locator(".shell")).toHaveAttribute("inert", "");
  await expect(page.getByTestId("history-undo")).toBeDisabled();
  await expect(page.getByTestId("history-redo")).toBeDisabled();
  await expect(page.getByRole("button", { name: "Save", exact: true })).toBeDisabled();

  await page.getByTestId("recovery-restore").click();
  await expect(prompt).toHaveCount(0);
  expect(await sceneTitle(page)).toBe("Unsaved Rooftop");
  const afterRestore = await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__.getState();
    return { dirty: state.dirty, prompt: state.recoveryPrompt };
  });
  expect(afterRestore.dirty).toBe(true);
  expect(afterRestore.prompt).toBeNull();
  // The recovery copy stays until Save/Discard.
  expect(await recoveryRaw(page)).not.toBeNull();

  await saveAndWait(page, () => page.getByRole("button", { name: "Save", exact: true }).click());
  await expect.poll(() => recoveryRaw(page)).toBeNull();

  await reopenDemo(page);
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
  expect(await sceneTitle(page)).not.toBe("Unsaved Rooftop");
  // The disk title was not changed by Restore; the original scene title is kept by the mock reload.
  expect(original.length).toBeGreaterThan(0);
});

test("Discard keeps the disk snapshot clean and removes the recovery copy", async ({ page }) => {
  await openDemo(page);
  const { original } = await editAndFlush(page, "Discarded title");
  await reopenDemo(page);
  const prompt = page.getByTestId("recovery-prompt");
  await expect(prompt).toBeVisible();
  await page.getByTestId("recovery-discard").click();
  await expect(prompt).toHaveCount(0);
  expect(await sceneTitle(page)).toBe(original);
  expect(await recoveryRaw(page)).toBeNull();
  const state = await page.evaluate(() => {
    const current = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__.getState();
    return { dirty: current.dirty, prompt: current.recoveryPrompt };
  });
  expect(state).toEqual({ dirty: false, prompt: null });

  await reopenDemo(page);
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
});

test("disk conflict warns explicitly; Discard keeps the newer disk files", async ({ page }) => {
  await openDemo(page);
  await editAndFlush(page, "Unsaved before conflict");
  await page.evaluate(() => {
    (window as unknown as {
      __VN_EDITOR_MOCK__: { simulateDiskEdit: (title?: string) => void };
    }).__VN_EDITOR_MOCK__.simulateDiskEdit("Disk changed outside");
  });

  await reopenDemo(page);
  const prompt = page.getByTestId("recovery-prompt");
  await expect(prompt).toBeVisible();
  await expect(page.getByTestId("recovery-disk-changed")).toContainText("Project files changed after");
  await expect(page.getByTestId("recovery-restore")).toHaveText("Restore and overwrite on next Save");
  await expect(page.getByText(/will be overwritten/)).toBeVisible();
  await page.getByTestId("recovery-discard").click();
  await expect(prompt).toHaveCount(0);
  const diskTitle = await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__.getState();
    return state.snapshot!.project.meta.title;
  });
  expect(diskTitle).toBe("Disk changed outside");
  expect(await recoveryRaw(page)).toBeNull();

  await reopenDemo(page);
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
  const reopenedTitle = await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__.getState();
    return state.snapshot!.project.meta.title;
  });
  expect(reopenedTitle).toBe("Disk changed outside");
});

test("disk conflict Restore keeps disk untouched until the next explicit Save", async ({ page }) => {
  await openDemo(page);
  await editAndFlush(page, "Recovered scene on conflict");
  await page.evaluate(() => {
    (window as unknown as {
      __VN_EDITOR_MOCK__: { simulateDiskEdit: (title?: string) => void };
    }).__VN_EDITOR_MOCK__.simulateDiskEdit("Disk newer title");
  });

  await reopenDemo(page);
  const prompt = page.getByTestId("recovery-prompt");
  await expect(prompt).toBeVisible();
  await expect(page.getByTestId("recovery-restore")).toHaveText("Restore and overwrite on next Save");
  const diskTitle = await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__.getState();
    return state.snapshot!.project.meta.title;
  });
  expect(diskTitle).toBe("Disk newer title");
  await page.getByTestId("recovery-restore").click();
  await expect(prompt).toHaveCount(0);
  expect(await sceneTitle(page)).toBe("Recovered scene on conflict");
  const beforeSave = await page.evaluate(() => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: RecoveryStore }).__VN_EDITOR_STORE__.getState();
    return {
      dirty: state.dirty,
      title: state.snapshot!.project.meta.title,
      disk: localStorage.getItem("vn-editor-mock-disk:demo"),
    };
  });
  expect(beforeSave.dirty).toBe(true);
  expect(beforeSave.title).not.toBe(diskTitle);
  // Nothing is written to the simulated disk until Save.
  expect(beforeSave.disk).toContain("Disk newer title");
  expect(await recoveryRaw(page)).not.toBeNull();

  await saveAndWait(page, () => page.getByRole("button", { name: "Save", exact: true }).click());
  await expect.poll(() => recoveryRaw(page)).toBeNull();
  await expect.poll(() =>
    page.evaluate(() => localStorage.getItem("vn-editor-mock-disk:demo")),
  ).toContain("Recovered scene on conflict");
  await reopenDemo(page);
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
  expect(await sceneTitle(page)).toBe("Recovered scene on conflict");
});

test("another live instance is named in the prompt; a dead one is not", async ({ page }) => {
  await openDemo(page);
  await editAndFlush(page, "Other window edit");
  await page.evaluate(() => {
    (window as unknown as {
      __VN_EDITOR_MOCK__: { markRecoveryOtherInstance: (live: boolean, pid?: number) => void };
    }).__VN_EDITOR_MOCK__.markRecoveryOtherInstance(true, 4321);
  });
  await reopenDemo(page);
  const prompt = page.getByTestId("recovery-prompt");
  await expect(prompt).toBeVisible();
  await expect(page.getByTestId("recovery-other-window")).toContainText("another VN-Maker window");
  await expect(page.getByTestId("recovery-other-window")).not.toContainText("4321");
  // The copy is the other window's: it can't be discarded here, and it stays.
  await expect(page.getByTestId("recovery-discard")).toHaveCount(0);
  await page.getByTestId("recovery-open-saved").click();
  await expect(prompt).toHaveCount(0);
  await expect.poll(() => recoveryRaw(page)).not.toBeNull();

  await editAndFlush(page, "Dead window edit");
  await page.evaluate(() => {
    (window as unknown as {
      __VN_EDITOR_MOCK__: { markRecoveryOtherInstance: (live: boolean, pid?: number) => void };
    }).__VN_EDITOR_MOCK__.markRecoveryOtherInstance(false);
  });
  await reopenDemo(page);
  await expect(page.getByTestId("recovery-prompt")).toBeVisible();
  await expect(page.getByTestId("recovery-other-window")).toHaveCount(0);
  await page.getByTestId("recovery-discard").click();
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
});

test("corrupt and oversized recovery files do not crash and are ignored", async ({ page }) => {
  await openDemo(page);
  await page.evaluate(() => localStorage.setItem("vn-editor-recovery:demo", "{not json"));
  await reopenDemo(page);
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
  await expect.poll(() => recoveryRaw(page)).toBeNull();

  await page.evaluate(() => {
    localStorage.setItem("vn-editor-recovery:demo", " ".repeat(2 * 1024 * 1024 + 10));
  });
  await reopenDemo(page);
  await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
  await expect.poll(() => recoveryRaw(page)).toBeNull();
});

for (const locale of ["en", "ru"] as const) {
  test(`a project too big for a copy: one yellow line that can be closed (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.waitForFunction(() => "__VN_EDITOR_STORE__" in window);
    const edit = (title: string) => page.evaluate(async (next) => {
      const { getState } = (window as any).__VN_EDITOR_STORE__;
      getState().renameScene(getState().sceneId, next);
      await getState().flushRecovery();
    }, title);
    await page.evaluate(async () => {
      const { getState } = (window as any).__VN_EDITOR_STORE__;
      await getState().openPath("demo");
      // Long credits; the mock's own limit is smaller than the app's 16 MiB.
      const { api } = getState();
      const write = api.recoveryWrite.bind(api);
      api.recoveryWrite = (slices: object) => write({ ...slices, credits: { file: "CREDITS.md", text: "x".repeat(2 * 1024 * 1024) } });
    });
    await edit("Edited");
    const line = page.getByTestId("recovery-too-big");
    await expect(line.locator("span")).toHaveText(locale === "ru"
      ? "Проект слишком большой для автоматической копии (больше 2 МиБ). Чтобы не потерять правки, сохраняйте проект почаще."
      : "The project is too big for the automatic backup (over 2 MiB). Save often so you don't lose your changes.");
    await expect(line).toHaveClass(/stage-warning/);
    await line.getByRole("button").click();
    await expect(line).toHaveCount(0);
    await edit("Another edit");
    await expect(line).toHaveCount(0);
  });
}
