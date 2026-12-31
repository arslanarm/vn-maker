import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test, type Page } from "./test";

const FONT = readFileSync(fileURLToPath(new URL("../../../examples/demo/assets/fonts/LiberationSerif-Regular.ttf", import.meta.url)));

test("font import requires a licence and writes a <stem>_LICENSE.txt sidecar", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: "Import files…", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Import files" });

  // Without a licence the font waits, and says what it needs.
  await page
    .getByLabel("Files", { exact: true })
    .setInputFiles({ name: "qa_font.otf", mimeType: "font/otf", buffer: FONT });
  await expect(modal.getByTestId("import-file")).toContainText("Needs a licence: choose it below.");
  await expect(modal.getByTestId("import-run")).toBeDisabled();

  // With a licence both the font and its sidecar land under assets/fonts/.
  await page
    .getByLabel("Licence files")
    .setInputFiles({ name: "OFL.txt", mimeType: "text/plain", buffer: Buffer.from("SIL OFL 1.1") });
  await modal.getByTestId("import-run").click();
  await expect(modal.locator(".notice[role=\"status\"]")).toContainText("Added 1 file and 1 licence.");
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Fonts", exact: true }).click();
  await expect(page.locator(".asset-card", { hasText: "qa font" })).toBeVisible();
  await expect(page.locator(".asset-card", { hasText: "qa_font_LICENSE.txt" })).toHaveCount(0);
});

const PNG = Buffer.from("89504e470d0a1a0a", "hex");
const file = (name: string, buffer: Buffer = Buffer.from("text")) => ({ name, mimeType: "", buffer });

async function openImport(page: Page, lang = "en") {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Library", exact: true }).click();
  await page.getByTestId("language-switch").selectOption(lang);
  await page.getByRole("button", { name: lang === "ru" ? "Импорт" : "Import", exact: true }).click();
  await page.getByRole("menuitem", { name: lang === "ru" ? "Импортировать файлы…" : "Import files…", exact: true }).click();
  return page.getByRole("dialog");
}
const inProject = (page: Page) => page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().snapshot.assets.map((asset: { path: string }) => asset.path) as string[]);

test("the import guesses each file's type, lets it be changed, and says why a file stays (#9efjegsa)", async ({ page }) => {
  const modal = await openImport(page);
  await modal.locator('input[type="file"]').setInputFiles([file("hall.png", PNG), file("rain.mp3"), file("book.pdf"), file("notes.txt")]);
  const row = (name: string) => modal.getByTestId("import-file").filter({ hasText: name });
  const type = (name: string) => modal.getByLabel(`Type of ${name}`);
  await expect(type("hall.png")).toHaveValue("image");
  await expect(type("rain.mp3")).toHaveValue("audio");
  await expect(row("book.pdf")).toContainText("The game can't use a file of this kind.");
  await expect(row("notes.txt")).toContainText("A licence goes in together with its font.");
  // No font, no question about a licence.
  await expect(modal.getByTestId("import-licence")).toHaveCount(0);
  const run = modal.getByTestId("import-run");
  await expect(run).toHaveText("Import (2)");

  await type("hall.png").selectOption("audio");
  await expect(row("hall.png")).toContainText("A sound has to be OGG, MP3 or WAV.");
  await expect(run).toHaveText("Import (1)");
  await type("hall.png").selectOption("image");
  await run.click();
  await expect(modal.getByTestId("import-summary")).toHaveText("Added 2 files.");
  // What didn't go in is still in the list.
  await expect(modal.getByTestId("import-file")).toHaveText([/book\.pdf/, /notes\.txt/]);
  await expect(run).toBeDisabled();
  expect(await inProject(page)).toEqual(expect.arrayContaining(["assets/images/hall.png", "assets/audio/rain.mp3"]));
});

test("a font in the import asks for its licence and refuses a font as one (#9efjegsa)", async ({ page }) => {
  const modal = await openImport(page, "ru");
  await modal.locator('input[type="file"]').setInputFiles([file("Own.ttf", FONT), file("hall.png", PNG)]);
  const run = modal.getByTestId("import-run"), licence = modal.getByTestId("import-licence");
  await expect(run).toHaveText("Импортировать (1)");
  await licence.locator("input").setInputFiles(file("Bold.ttf", FONT));
  await expect(licence).toContainText("Это файл шрифта, а не лицензия. Выберите текст лицензии, обычно OFL.txt.");
  await expect(run).toHaveText("Импортировать (1)");
  await licence.locator("input").setInputFiles(file("OFL.txt"));
  // Now it is one of the files, with its font; there is nothing more to ask.
  await expect(licence).toHaveCount(0);
  await expect(modal.getByLabel("Тип файла OFL.txt").locator("option:checked")).toHaveText("Лицензия к Own.ttf");
  await expect(run).toHaveText("Импортировать (2)");
  await run.click();
  await expect(modal.getByTestId("import-summary")).toHaveText("Добавлено: 2 файла и 1 лицензия.");
  await expect(modal.getByTestId("import-file")).toHaveCount(0);
  expect(await inProject(page)).toEqual(expect.arrayContaining(["assets/images/hall.png", "assets/fonts/Own.ttf", "assets/fonts/Own_LICENSE.txt"]));
});
