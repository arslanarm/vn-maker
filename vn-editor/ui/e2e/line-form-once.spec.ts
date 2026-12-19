import { expect, test } from "@playwright/test";
import { panel } from "./v2";

const TEXT = {
  en: { open: "Open demo project", showAs: "Show as", box: "Dialogue box", caption: "Caption" },
  ru: { open: "Открыть демо-проект", showAs: "Показать как", box: "Окно диалога", caption: "Субтитр" },
} as const;

for (const locale of ["en", "ru"] as const) {
  test(`new Caption moment: typing 10 characters keeps Show as and Caption style once; switching box/caption keeps it once (${locale})`, async ({ page }) => {
    const t = TEXT[locale];
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
    await page.goto("/");
    await page.getByRole("button", { name: t.open }).click();
    await page.getByTestId("moment-strip").waitFor({ timeout: 30_000 });
    await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
    await page.locator(".v2-new-moment").click();
    await page.getByTestId("moment-add-type-caption").click();
    const inspector = panel(page);
    await inspector.waitFor();
    const showAs = inspector.getByRole("radiogroup", { name: t.showAs });
    await expect(showAs).toHaveCount(1);
    await expect(inspector.getByTestId("stage-caption-style")).toHaveCount(1);

    // Ten characters in the caption's own text box.
    await inspector.getByTestId("stage-edit-as-text").click();
    const area = inspector.getByTestId("stage-line-text");
    await area.fill("Ten chars!");
    await expect(area).toHaveValue("Ten chars!");
    await expect(showAs).toHaveCount(1);
    await expect(inspector.getByTestId("stage-caption-style")).toHaveCount(1);

    // Dialogue box and back: still one pair.
    await showAs.getByRole("radio", { name: t.box }).click();
    await expect(showAs).toHaveCount(1);
    await expect(inspector.getByTestId("stage-caption-style")).toHaveCount(0);
    await expect(showAs.getByRole("radio", { name: t.box })).toHaveAttribute("aria-checked", "true");
    await showAs.getByRole("radio", { name: t.caption }).click();
    await expect(showAs).toHaveCount(1);
    await expect(inspector.getByTestId("stage-caption-style")).toHaveCount(1);
    await expect(showAs.getByRole("radio", { name: t.caption })).toHaveAttribute("aria-checked", "true");
  });

  test(`new Caption moment: typing right after creating it keeps Show as and Caption style once (${locale})`, async ({ page }) => {
    const t = TEXT[locale];
    await page.setViewportSize({ width: 1280, height: 720 });
    await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
    await page.goto("/");
    await page.getByRole("button", { name: t.open }).click();
    await page.getByTestId("moment-strip").waitFor({ timeout: 30_000 });
    await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
    await page.locator(".v2-new-moment").click();
    await page.getByTestId("moment-add-type-caption").click();
    const inspector = panel(page);
    await inspector.waitFor();
    const showAs = inspector.getByRole("radiogroup", { name: t.showAs });
    await expect(showAs).toHaveCount(1);
    await expect(inspector.getByTestId("stage-caption-style")).toHaveCount(1);

    // A new Caption is selected on the stage and opens its field over the
    // caption itself; typing begins there, without pressing "Edit as text".
    const stage = page.getByTestId("story-stage");
    await expect(stage).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
    const field = page.locator(".stage-text-field");
    await expect(field).toBeFocused({ timeout: 10_000 });
    await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
    await page.keyboard.type("Ten chars!");
    await expect(field).toHaveText("Ten chars!");
    await expect.poll(() => page.evaluate(() => {
      const state = (window as unknown as {
        __VN_EDITOR_STORE__: { getState(): { sceneId: string; snapshot: { project: { scenes: Record<string, { steps: Array<{ type: string; presentation?: string; text?: string }> }> } } } };
      }).__VN_EDITOR_STORE__.getState();
      return state.snapshot.project.scenes[state.sceneId].steps
        .filter((step) => step.type === "line" && step.presentation === "caption")
        .map((step) => step.text);
    })).toEqual(["Ten chars!"]);
    await expect(showAs).toHaveCount(1);
    await expect(inspector.getByTestId("stage-caption-style")).toHaveCount(1);
  });
}
