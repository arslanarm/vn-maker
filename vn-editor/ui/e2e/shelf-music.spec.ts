import { expect, test, type Page } from "@playwright/test";

// Music on the Sound shelf (#vc6auts6): a long file is offered as music and
// repeats, and the tile's menu adds it the other way.

type Step = { type: string; asset?: string; loop?: boolean };
type State = { sceneId: string; snapshot: { project: { scenes: Record<string, { steps: Step[] }> } } };

const TEXT = {
  en: { open: "Open demo project", sound: "Sound", asMusic: "Add as music", asSound: "Add as sound", playsMusic: /^Music “theme long” plays from moment 1\./, isSound: /^Sound theme long is in moment 1\./ },
  ru: { open: "Открыть демо-проект", sound: "Звук", asMusic: "Добавить как музыку", asSound: "Добавить как звук", playsMusic: /^Музыка «theme long» играет с момента 1\./, isSound: /^Звук theme long — в моменте 1\./ },
} as const;

/** A silent WAV of 100 bytes a second. */
function wav(seconds: number): Buffer {
  const data = Buffer.alloc(seconds * 100);
  const head = Buffer.alloc(44);
  head.write("RIFF", 0);
  head.writeUInt32LE(36 + data.length, 4);
  head.write("WAVEfmt ", 8);
  head.writeUInt32LE(16, 16);
  head.writeUInt16LE(1, 20);
  head.writeUInt16LE(1, 22);
  head.writeUInt32LE(100, 24);
  head.writeUInt32LE(100, 28);
  head.writeUInt16LE(1, 32);
  head.writeUInt16LE(8, 34);
  head.write("data", 36);
  head.writeUInt32LE(data.length, 40);
  return Buffer.concat([head, data]);
}

const played = (page: Page, name: string) =>
  page.evaluate((file) => {
    const { sceneId, snapshot } = (window as unknown as { __VN_EDITOR_STORE__: { getState(): State } }).__VN_EDITOR_STORE__.getState();
    return snapshot.project.scenes[sceneId].steps
      .filter((step) => step.asset === `assets/audio/${file}`)
      .map((step) => [step.type, step.loop ?? null]);
  }, name);

for (const locale of ["en", "ru"] as const) {
  test(`a long file is music, a short or unreadable one a sound, and the menu overrules (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    await page.setViewportSize({ width: 1280, height: 800 });
    await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
    await page.goto("/");
    await page.getByRole("button", { name: text.open }).click();
    const shelf = page.getByTestId("stage-shelf");
    await shelf.getByRole("radio", { name: text.sound }).click();
    await shelf.getByTestId("shelf-import-input").setInputFiles([
      { name: "theme_long.wav", mimeType: "audio/wav", buffer: wav(21) },
      { name: "knock.wav", mimeType: "audio/wav", buffer: wav(2) },
      { name: "odd.ogg", mimeType: "audio/ogg", buffer: Buffer.from("not a sound") },
    ]);
    const tile = (kind: string, name: string) => shelf.locator(`[data-shelf-item="${kind}:assets/audio/${name}"]`);
    await expect(tile("music", "theme_long.wav")).toBeVisible();
    await expect(tile("sound", "knock.wav")).toBeVisible();
    await expect(tile("sound", "odd.ogg")).toBeVisible();
    await expect(shelf.getByRole("alert")).toHaveCount(0);

    // The usual way: a click adds repeating music and says so.
    await tile("music", "theme_long.wav").click();
    expect(await played(page, "theme_long.wav")).toEqual([["music", true]]);
    await expect(page.getByTestId("stage-note")).toContainText(text.playsMusic);

    // The other way, from the keyboard: only what the tile does not do itself.
    const more = (name: string) => shelf.locator(".shelf-audio", { has: page.locator(`[data-shelf-item$="/${name}"]`) }).getByTestId("shelf-more");
    await more("theme_long.wav").focus();
    await page.keyboard.press("Enter");
    const menu = page.getByTestId("shelf-menu");
    await expect(menu.getByRole("menuitem")).toHaveText([text.asSound]);
    await expect(menu.getByRole("menuitem")).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu).toHaveCount(0);
    await expect(more("theme_long.wav")).toBeFocused();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Enter");
    await expect(menu).toHaveCount(0);
    expect(await played(page, "theme_long.wav")).toEqual(expect.arrayContaining([["sound", null]]));
    await expect(page.getByTestId("stage-note")).toContainText(text.isSound);

    // By right click too, and the menu stays in the window.
    await tile("sound", "knock.wav").click({ button: "right" });
    await expect(menu.getByRole("menuitem")).toHaveText([text.asMusic]);
    const box = (await menu.boundingBox())!;
    expect(box.x).toBeGreaterThanOrEqual(0);
    expect(box.x + box.width).toBeLessThanOrEqual(1280);
    expect(box.y + box.height).toBeLessThanOrEqual(800);
    await menu.getByRole("menuitem").click();
    expect(await played(page, "knock.wav")).toEqual([["music", true]]);
    await expect(tile("music", "knock.wav")).toBeVisible();
  });
}
