import { expect, test, type Page } from "@playwright/test";

// The editor's page is here again after its process died (#sjvrjnkk). A reload
// stands for the crash; the host's side is src-tauri/src/page_crash.rs.

const TEXT = {
  en: { open: "Open demo project", restarted: "The editor window stopped responding, so it was restarted.", kept: "Your unsaved changes are still here.", close: "Close", title: "The editor window stopped responding again", restart: "Restart the window", quit: "Close the editor", again: "If this keeps happening, close the editor and open it again.", copy: "Your unsaved changes are kept for recovery." },
  ru: { open: "Открыть демо-проект", restarted: "Окно редактора перестало отвечать, поэтому оно перезапущено.", kept: "Несохранённые правки на месте.", close: "Закрыть", title: "Окно редактора снова перестало отвечать", restart: "Перезапустить окно", quit: "Закрыть редактор", again: "Если это повторяется, закройте и снова откройте редактор.", copy: "Несохранённые правки сохранены для восстановления." },
} as const;
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };

async function crash(page: Page, path: string) {
  await page.evaluate((path) => sessionStorage.setItem("vn-mock-window-restarted", path), path);
  await page.reload();
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`after a crash the project is open with its unsaved changes, and a line says so (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByRole("button", { name: text.open }).click();
    await expect(page.locator(".v2-shell")).toBeVisible();
    const note = page.getByTestId("window-restarted");
    await expect(note).toHaveCount(0);

    // Nothing was edited: only the first sentence.
    await crash(page, "demo");
    await expect(page.locator(".v2-shell")).toBeVisible();
    await expect(note.locator("span")).toHaveText(text.restarted);
    await note.getByRole("button", { name: text.close }).click();
    await expect(note).toHaveCount(0);

    await page.evaluate(async () => {
      const store = (window as unknown as Win).__VN_EDITOR_STORE__;
      store.getState().renameScene(store.getState().sceneId, "Edited before the crash");
      await store.getState().flushRecovery();
    });
    await crash(page, "demo");
    await expect(note.locator("span")).toHaveText(`${text.restarted} ${text.kept}`);
    await expect(page.getByTestId("recovery-prompt")).toHaveCount(0);
    await expect(page.locator(".topbar .dirty")).toBeVisible();
    await expect(page.locator(".v2-scene-switch select option:checked")).toHaveText("Edited before the crash");
    // Under the top bar, inside the window.
    const bar = (await page.locator(".topbar").boundingBox())!;
    const box = (await note.boundingBox())!;
    expect(box.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
  });

  test(`after several crashes in a row a window asks what to do (${locale})`, async ({ page }) => {
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/crashed.html");
    const dialog = page.getByRole("alertdialog", { name: text.title });
    await expect(dialog).toBeVisible();
    // The edits are named only when the host has a copy of them.
    await expect(dialog.locator("#crashed-text")).toHaveText(text.again);
    await page.goto("/crashed.html?edits=kept");
    await expect(dialog.locator("#crashed-text")).toHaveText(`${text.copy} ${text.again}`);
    await expect(dialog.getByRole("button", { name: text.quit })).toBeVisible();
    const restart = dialog.getByRole("button", { name: text.restart });
    await expect(restart).toBeFocused();
    await restart.click();
    await expect(page.getByRole("button", { name: text.open })).toBeVisible();
  });
}

test("without an open project the line stands on the welcome screen and goes by itself", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  await crash(page, "");
  const note = page.getByTestId("window-restarted");
  await expect(note.locator("span")).toHaveText(TEXT.en.restarted);
  await page.clock.runFor(14_000);
  await expect(note).toBeVisible();
  await page.clock.runFor(2_000);
  await expect(note).toHaveCount(0);
});
