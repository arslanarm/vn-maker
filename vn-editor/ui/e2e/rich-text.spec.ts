import { expect, test } from "@playwright/test";

async function selectText(locator: ReturnType<typeof test.extend> extends never ? never : any, from: number, to: number) {
  await locator.evaluate((element: HTMLTextAreaElement, range: [number, number]) => {
    element.focus();
    element.setSelectionRange(range[0], range[1]);
  }, [from, to] as [number, number]);
}


async function selectWord(locator: any, word: string) {
  await locator.evaluate((element: HTMLTextAreaElement, target: string) => {
    const start = element.value.indexOf(target);
    element.focus();
    element.setSelectionRange(start, start + target.length);
  }, word);
}

test("rich-text toolbar wraps tags, highlights them and updates the styled preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();

  const text = page.locator('textarea[data-issue-field="text"]');
  const lineField = page.locator('[data-rich-field="text"]');
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-line")).toContainText("Nice");

  // Bold via toolbar: tags wrap the selection, overlay highlights the tag and
  // the mock still renders a bold run.
  await selectText(text, 0, 4);
  await lineField.getByTestId("rich-bold").click();
  await expect(text).toHaveValue("{b}Nice{/b} view, isn't it?");
  await expect(lineField.locator(".rich-tag").first()).toHaveText("{b}");
  await expect(player.locator("#still-line .rich-run").first()).toHaveText("Nice");
  await expect(player.locator("#still-line .rich-run").first()).toHaveCSS("font-weight", "700");

  // Ctrl+I wraps the same selection after it was restored inside the tags.
  await page.keyboard.press("Control+i");
  await expect(text).toHaveValue("{b}{i}Nice{/i}{/b} view, isn't it?");
  await expect(player.locator("#still-line .rich-run").first()).toHaveCSS("font-style", "italic");

  // Colour picker wraps the selection and preview shows the chosen colour.
  await selectWord(text, "view");
  await lineField.getByLabel("Colour").fill("#ff0000");
  await expect(text).toHaveValue("{b}{i}Nice{/i}{/b} {color=#ff0000}view{/color}, isn't it?");
  const colored = player.locator("#still-line .rich-run", { hasText: "view" });
  await expect(colored).toHaveCSS("color", "rgb(255, 0, 0)");

  // Shake and wave buttons insert motion tags with their strength.
  await selectWord(text, "view");
  await lineField.getByTestId("rich-shake").click();
  await expect(text).toHaveValue(/\{shake=8\}view\{\/shake\}/);
  await expect(lineField.locator(".rich-tag").filter({ hasText: "{shake=8}" })).toBeVisible();

  // Pause and speed are only on line fields, not choice labels.
  await lineField.getByTestId("rich-wait").click();
  await expect(text).toHaveValue(/\{w=0\.5\}/);
  await expect(lineField.getByTestId("rich-speed")).toBeVisible();

  // Choice labels keep styles/motion but hide timing controls and the line
  // presentation toggle is absent there.
  const optionInput = page.locator('textarea[data-issue-field="options[0].text"]');
  const optionField = page.locator('[data-rich-field="options[0].text"]');
  await optionInput.scrollIntoViewIfNeeded();
  await expect(optionField.getByTestId("rich-wait")).toHaveCount(0);
  await expect(optionField.getByTestId("rich-speed")).toHaveCount(0);
  await expect(optionField.getByTestId("rich-shake")).toHaveCount(1);
  await selectText(optionInput, 0, 3);
  await optionField.getByTestId("rich-shake").click();
  await expect(optionInput).toHaveValue("{shake=8}Say{/shake} hello");

  // Inline problems mark malformed tags using wasm spans.
  await text.scrollIntoViewIfNeeded();
  await text.fill("{foo}unclosed");
  await expect(lineField.getByTestId("rich-problems")).toBeVisible();
  await expect(lineField.locator(".rich-problem").first()).toBeVisible();
});

test("line presentation toggles to a caption, hides the speaker and previews as a caption", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "Nice" }).first().click();

  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(page.locator('select[data-issue-field="speaker"]')).toBeVisible();
  await expect(page.locator('select[data-issue-field="speaker"]')).toHaveValue("anna");
  await page.getByTestId("line-caption").click();
  await expect(page.locator('select[data-issue-field="speaker"]')).toHaveCount(0);
  await expect(page.locator('select[data-issue-field="caption_style"]')).toBeVisible();
  await expect(player.locator("#still-line")).toHaveClass(/caption/);
  await expect(player.locator("#still-line")).toHaveAttribute("data-presentation", "caption");
  await expect(player.locator("#still-line .still-speaker")).toHaveCount(0);

  await page.getByTestId("line-box").click();
  const speaker = page.locator('select[data-issue-field="speaker"]');
  await expect(speaker).toBeVisible();
  await expect(speaker).toHaveValue("anna");
  await expect(player.locator("#still-line")).not.toHaveClass(/caption/);
});

test("choice step labels allow styling and motion, hide timing controls and render styled choices in preview", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: /Talk/ }).click();
  await page.locator(".steps li button.step").filter({ hasText: "options" }).first().click();
  const player = page.frameLocator('iframe[data-testid="preview-frame"]');
  await expect(player.locator("#still-choices .rich-run").first()).toContainText("Ask about school");

  const label = page.locator('textarea[data-issue-field="options[0].label"]');
  const field = page.locator('[data-rich-field="options[0].label"]');
  await expect(field.getByTestId("rich-wait")).toHaveCount(0);
  await expect(field.getByTestId("rich-speed")).toHaveCount(0);
  await selectWord(label, "Ask");
  await field.getByTestId("rich-bold").click();
  await expect(label).toHaveValue("{b}Ask{/b} about school");
  await expect(player.locator("#still-choices .rich-run").first()).toHaveCSS("font-weight", "700");
  await field.getByTestId("rich-wave").click();
  await expect(player.locator("#still-choices .rich-run").first()).toHaveAttribute("data-wave", "10");
});
