import { expect, test } from "@playwright/test";

const PNG = Buffer.from(
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=",
  "base64",
);

test("asset picker searches, previews and imports a background", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.getByRole("button", { name: /^Rooftop/ }).click();
  // A scene opens on its first moment's line: pick its background step.
  await page.getByRole("button", { name: "Show every step" }).click();
  await page.getByTestId("strip-step-0").click();

  await page.getByTestId("stage-inspector").getByRole("button", { name: "Choose Background image" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose image" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Search files").fill("bg_rooftop");
  await expect(dialog.getByRole("option", { name: /bg_rooftop/ })).toBeVisible();
  await dialog.getByRole("option", { name: /bg_rooftop/ }).dblclick();
  await expect(dialog).toBeHidden();
  await expect(page.getByTestId("stage-inspector").locator('[data-issue-field="asset"]')).toContainText("bg_rooftop");
  await expect(page.getByTestId("stage-inspector").locator('[data-issue-field="asset"] img')).toBeVisible();

  await page.getByTestId("stage-inspector").getByRole("button", { name: "Choose Background image" }).click();
  const chooser = page.waitForEvent("filechooser");
  await dialog.getByRole("button", { name: "Import…" }).click();
  await (await chooser).setFiles({
    name: "picked.png",
    mimeType: "image/png",
    buffer: PNG,
  });
  await expect(dialog.getByRole("option", { name: "picked" })).toBeVisible();
  await dialog.locator(".asset-modal-preview").getByRole("button", { name: "Close" }).click();
  await expect(page.getByTestId("stage-inspector").locator('[data-issue-field="asset"]')).toContainText("picked");
});

test("show step expression picker shows and changes thumbnails", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.getByRole("button", { name: /^Rooftop/ }).click();
  // A scene opens on its first moment's line: pick its background step.
  await page.getByRole("button", { name: "Show every step" }).click();
  await page.getByTestId("strip-step-0").click();
  // The step's own panel (#z28cc3hj); the old Steps column goes in #wpt3zwa9.
  await page.getByTestId("strip-step-2").click();

  const current = page.getByTestId("stage-inspector").locator(".expression-picker-current img");
  await expect(current).toBeVisible();
  const before = await current.getAttribute("src");
  await page.getByTestId("stage-inspector").getByRole("button", { name: "Expression smile" }).click();
  await expect
    .poll(async () => current.getAttribute("src"))
    .not.toBe(before);
});


test("successive imports keep earlier mock thumbnails valid", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.getByRole("button", { name: /^Rooftop/ }).click();
  // A scene opens on its first moment's line: pick its background step.
  await page.getByRole("button", { name: "Show every step" }).click();
  await page.getByTestId("strip-step-0").click();

  for (const name of ["first.png", "second.png"]) {
    await page.getByTestId("stage-inspector").getByRole("button", { name: "Choose Background image" }).click();
    const dialog = page.getByRole("dialog", { name: "Choose image" });
    const chooser = page.waitForEvent("filechooser");
    await dialog.getByRole("button", { name: "Import…" }).click();
    await (await chooser).setFiles({ name, mimeType: "image/png", buffer: PNG });
    await expect(dialog.getByRole("option", { name: name.replace(".png", "") })).toBeVisible();
    await dialog.locator(".asset-modal-preview").getByRole("button", { name: "Close" }).click();
  }

  await page.getByTestId("stage-inspector").getByRole("button", { name: "Choose Background image" }).click();
  const dialog = page.getByRole("dialog", { name: "Choose image" });
  for (const name of ["first.png", "second.png"]) {
    await expect
      .poll(async () =>
        dialog
          .getByRole("option", { name: name.replace(".png", "") })
          .locator("img")
          .evaluate((image: HTMLImageElement) => image.naturalWidth),
      )
      .toBeGreaterThan(0);
  }
});


test("rendering audio fields and the Theme tab never asks for asset previews", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.getByRole("button", { name: /^Rooftop/ }).click();
  // A scene opens on its first moment's line: pick its background step.
  await page.getByRole("button", { name: "Show every step" }).click();
  await page.getByTestId("strip-step-0").click();

  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => { api: { assetPreview: (path: string) => Promise<string | null> } };
        setState: (patch: unknown) => void;
      };
    }).__VN_EDITOR_STORE__;
    const api = store.getState().api;
    const calls: string[] = [];
    (window as unknown as { __previewCalls: string[] }).__previewCalls = calls;
    store.setState({
      api: {
        ...api,
        assetPreview: (path: string) => {
          calls.push(path);
          return api.assetPreview(path);
        },
      },
    });
  });

  await page.getByTestId("strip-step-1").click();
  await page.getByTestId("stage-inspector").getByRole("button", { name: "Choose Music" }).click();
  await expect(page.getByRole("dialog", { name: "Choose audio" })).toBeVisible();
  await expect(page.locator(".asset-audio-list")).toBeVisible();
  await page.getByRole("dialog", { name: "Choose audio" }).getByLabel("Close").click();

  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await expect(page.getByTestId("v2-empty-design")).toBeVisible();
  // An audio setting on All settings (title music) renders without asking
  // for an audio preview.
  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: { getState(): { setVisualSelectedId(id: string): void } };
    }).__VN_EDITOR_STORE__;
    store.getState().setVisualSelectedId("title.music");
  });
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "title.music");
  await page.getByTestId("open-all-settings").click();
  await expect(page.getByTestId("all-setting-title.music")).toBeVisible();

  const calls = await page.evaluate(
    () => (window as unknown as { __previewCalls: string[] }).__previewCalls,
  );
  // Image settings on the Design panel may legitimately load thumbnails; audio
  // fields must never request/preview an audio file without Play.
  expect(calls.filter((path) => /\.(ogg|mp3|wav)$/i.test(path))).toEqual([]);
});
