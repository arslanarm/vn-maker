import { expect, test } from "@playwright/test";

test("Screens workspace switches preview screens, state and reloads on theme edit", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByRole("button", { name: "Design", exact: true })).toBeVisible();
  const storageBefore = await page.evaluate(() =>
    Object.fromEntries(Object.keys(localStorage).sort().map((key) => [key, localStorage.getItem(key)])),
  );
  const frame = page.locator('iframe[title="player-preview"]');
  await expect(page.getByText("Mock preview — the real player runs in the desktop app")).toBeVisible();
  await expect(frame).toHaveAttribute("src", /screen=title/);
  await expect(frame).toHaveAttribute("data-preview-ready", "1");

  await page.getByLabel("Screen", { exact: true }).selectOption("settings");
  await expect(frame).toHaveAttribute("src", /screen=settings/);
  await page.getByLabel("Screen", { exact: true }).selectOption("load");
  await expect(frame).toHaveAttribute("src", /screen=load/);
  await page.getByLabel("Screen", { exact: true }).selectOption("game");
  await page.getByLabel("In-game state", { exact: true }).selectOption("no_quicksave");
  await expect(page.getByLabel("In-game state", { exact: true }).locator("option")).toHaveCount(2);
  await expect(frame).toHaveAttribute("src", /screen=game&state=no_quicksave/);
  await page.getByRole("button", { name: "1920×1080" }).click();
  await expect(frame).toHaveAttribute("data-preview-size", "1920x1080");

  const before = await frame.getAttribute("src");
  const color = page.locator('.theme-forms input[type="color"]').first();
  await color.fill("#ff0000");
  await expect(frame).not.toHaveAttribute("src", before ?? "");
  await expect(frame).toHaveAttribute("src", /screen=game&state=no_quicksave/);

  const storageAfter = await page.evaluate(() =>
    Object.fromEntries(Object.keys(localStorage).sort().map((key) => [key, localStorage.getItem(key)])),
  );
  expect(storageAfter).toEqual(storageBefore);
  await page.getByRole("button", { name: "Content", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Screens content" })).toBeVisible();
});
