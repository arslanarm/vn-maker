import { expect, test } from "@playwright/test";
import { openAllSettingsFor, themeAt } from "./design";

test("caption default style has no frame until explicitly added; active zone settings stay editable", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 1000 });
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  const all = await openAllSettingsFor(page, "game.hotspots.overlay");
  await all.getByTestId("list-caption-style-add").click();
  expect(await themeAt(page, "captions.styles.default.frame")).toBeNull();
  await all.getByTestId("list-caption-style").getByRole("button", { name: "Default caption style" }).click();
  const caption = page.getByTestId("v2-inspector");
  await expect(caption).toHaveAttribute("data-owner", "game.caption.default");
  await caption.getByTestId("list-caption-frame-add").click();
  expect(await themeAt(page, "captions.styles.default.frame.mode")).toBe("nine_slice");
  // The frame's own picture is a setting of the caption.
  await caption.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("v2-all-settings").getByTestId("all-setting-captions.styles.*.frame.image")).toBeVisible();
  // #5viqyvy3: an unset frame colour is drawn black, so its swatch is filled black, not the empty dotted one.
  expect(await themeAt(page, "captions.styles.default.frame.color")).toBeNull();
  const color = page.getByTestId("v2-all-settings").getByTestId("all-setting-captions.styles.*.frame.color");
  await expect(color.locator(".v2-swatch")).toContainText("Black");
  await expect(color.locator(".v2-swatch-empty")).toHaveCount(0);
  await expect(color.locator(".v2-swatch i")).toHaveCSS("background-color", "rgb(0, 0, 0)");
  // Zone settings (hotspots.*) are rows of the active zones owner.
  const zones = await openAllSettingsFor(page, "game.hotspots.overlay");
  await expect(zones.locator(".v2-setting-row")).not.toHaveCount(0);
});