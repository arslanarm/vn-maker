import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";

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
  const modal = page.getByRole("dialog", { name: "Import assets" });

  // Without a licence the import is refused with a readable message.
  await modal.getByRole("radio", { name: "Font" }).click();
  await page
    .getByLabel("Files", { exact: true })
    .setInputFiles({ name: "qa_font.otf", mimeType: "font/otf", buffer: FONT });
  await modal.getByRole("button", { name: "Import", exact: true }).click();
  await expect(modal.getByRole("alert")).toHaveText(/needs its licence file/);

  // With a licence both the font and its sidecar land under assets/fonts/.
  await page
    .getByLabel("Licence files")
    .setInputFiles({ name: "OFL.txt", mimeType: "text/plain", buffer: Buffer.from("SIL OFL 1.1") });
  await modal.getByRole("button", { name: "Import", exact: true }).click();
  await expect(modal.locator(".notice[role=\"status\"]")).toContainText("licences 1");
  await modal.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByRole("button", { name: "Fonts", exact: true }).click();
  await expect(page.locator(".asset-card", { hasText: "qa font" })).toBeVisible();
  await expect(page.locator(".asset-card", { hasText: "qa_font_LICENSE.txt" })).toHaveCount(0);
});
