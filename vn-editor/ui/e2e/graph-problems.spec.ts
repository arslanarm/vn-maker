import { expect, test } from "@playwright/test";

test("branching graph: nodes, choice labels, node click selects the scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Branching graph" }).click();

  await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
  await expect(page.getByTestId("scene-node-hallway")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(3);
  await expect(
    page.locator(".react-flow__edge-text").filter({ hasText: "Say hello" }),
  ).toHaveCount(1);

  await page.getByTestId("scene-node-hallway").click();
  await page.getByRole("button", { name: "Scene editor" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Hallway");
});

test("problems: filter tabs and jump-to-scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();

  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
  const tabs = page.locator(".problems-tabs");
  await expect(tabs.getByRole("button", { name: /^All/ })).toBeVisible();
  await expect(tabs.getByRole("button", { name: /^Story/ })).toBeVisible();
  await expect(tabs.getByRole("button", { name: /^Theme/ })).toBeVisible();
  await expect(tabs.getByRole("button", { name: /^Runtime/ })).toBeVisible();

  const unreachable = page.locator(".issue-row", { hasText: /cannot be reached/i }).first();
  await expect(unreachable).toBeVisible();
  await unreachable.click();

  // Jumped back to the scene editor on the unreachable scene.
  await expect(page.getByLabel("Scene title")).toHaveValue("New Scene");
});

test("graph: drag persists position, edge click selects target, controls visible", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "Branching graph" }).click();
  await expect(page.locator(".react-flow__minimap")).toBeVisible();
  await expect(page.getByRole("button", { name: "Zoom In" })).toBeVisible();

  // Drag the Rooftop node: the snapshot becomes dirty (graph_pos changed).
  const node = page.getByTestId("scene-node-rooftop");
  const box = await node.boundingBox();
  if (!box) throw new Error("node not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 90, box.y + box.height / 2 + 40, { steps: 8 });
  await page.mouse.up();
  await expect(page.locator(".dirty")).toBeVisible();

  // Click the "Say hello" edge: it selects the target scene (Talk).
  await page.locator(".react-flow__edge", { hasText: "Say hello" }).click();
  await page.getByRole("button", { name: "Scene editor" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Talking with Anna");
});

test("problems: jump to a step field and to the Theme tab, plus runtime issues", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();

  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          addIssues: (issues: unknown[]) => void;
          setRuntimeIssues: (issues: unknown[]) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    store.getState().addIssues([
      {
        severity: "error",
        kind: "unknown_variable",
        scene: "rooftop",
        step: 3,
        field: "text",
        message: "Step field test",
      },
      {
        severity: "error",
        kind: "theme_value",
        scene: null,
        step: null,
        field: "dialogue.box.color",
        message: "Theme colour test",
      },
    ]);
    store.getState().setRuntimeIssues([
      {
        severity: "warning",
        kind: "cycle",
        scene: "talk",
        step: null,
        field: "runtime",
        message: "Runtime stuck test",
      },
    ]);
  });

  await page.getByRole("button", { name: /Problems/ }).click();
  const tabs = page.locator(".problems-tabs");
  await expect(tabs.getByRole("button", { name: /^Theme/ })).toContainText("1");
  await expect(tabs.getByRole("button", { name: /^Runtime/ })).toContainText("1");

  // Jump to the step's text field.
  await page.locator(".issue-row", { hasText: "Step field test" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Rooftop");
  await expect
    .poll(() =>
      page.evaluate(
        () => (document.activeElement as HTMLElement | null)?.dataset.issueField ?? "",
      ),
    )
    .toBe("text");

  // Theme issue opens the Theme tab.
  await page.getByRole("button", { name: /Problems/ }).click();
  await page.locator(".issue-row", { hasText: "Theme colour test" }).click();
  await expect(page.getByRole("heading", { name: "Theme", exact: true })).toBeVisible();

  // Runtime issue is listed on its own tab and jumps to its scene.
  await page.getByRole("button", { name: /Problems/ }).click();
  await tabs.getByRole("button", { name: /^Runtime/ }).click();
  await page.locator(".issue-row", { hasText: "Runtime stuck test" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Talking with Anna");
});
