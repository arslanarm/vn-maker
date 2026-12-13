import { expect, test } from "@playwright/test";

test("font import requires a licence and writes a <stem>_LICENSE.txt sidecar", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.getByRole("button", { name: "Assets", exact: true }).click();

  // Without a licence the import is refused with a readable message.
  await page.getByRole("button", { name: "Import…" }).click();
  await page.getByLabel("Kind").selectOption("font");
  await page
    .getByLabel("Files")
    .setInputFiles({ name: "qa_font.otf", mimeType: "font/otf", buffer: Buffer.from([0, 1, 0, 0]) });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("alert")).toHaveText(/needs its licence file/);
  // The font dialog exposes a single licence picker.
  await expect(page.getByLabel("Licence file")).toHaveCount(1);

  // With a licence both the font and its sidecar land under assets/fonts/.
  await page
    .getByLabel("Licence file")
    .setInputFiles({ name: "OFL.txt", mimeType: "text/plain", buffer: Buffer.from("SIL OFL 1.1") });
  await page.getByRole("button", { name: "Import", exact: true }).click();
  await expect(page.getByRole("status")).toContainText("licences 1");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.locator(".asset-card", { hasText: "qa_font.otf" })).toBeVisible();
  await expect(page.locator(".asset-card", { hasText: "qa_font_LICENSE.txt" })).toBeVisible();
});
