import { expect, test } from "@playwright/test";
import { addAnswerCondition, addStep, answerConditionField, panel } from "./v2";
import { dragSceneToFreeSpot, mapSettled, mapTransform } from "./map";

test("branching graph: nodes, choice labels, node click selects the scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();

  await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
  await expect(page.getByTestId("scene-node-hallway")).toBeVisible();
  await expect(page.locator(".react-flow__edge")).toHaveCount(5);
  await expect(
    page.locator(".graph-edge-label").filter({ hasText: "Say hello" }),
  ).toHaveCount(1);

  await page.getByTestId("scene-node-hallway").click();
  await page.locator(".rail").getByRole("button", { name: "Scenes", exact: true }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Hallway");
});

test("problems: filter tabs and jump-to-scene", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("button", { name: "+ Scene" }).click();

  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.getByRole("heading", { name: "Problems" })).toBeVisible();
  await expect(page.getByTestId("problems-panel").getByText("Worth a look").or(page.getByText("Errors"))).toBeVisible();

  const unreachable = page.locator(".v2-problem-card", { hasText: /be reached from the start/i }).locator(".v2-repair").first();
  await expect(unreachable).toBeVisible();
  await unreachable.click();

  // Jumped back to the scene editor on the unreachable scene.
  await expect(page.getByLabel("Scene title")).toHaveValue("New Scene");
});

test("graph: drag persists position, edge click selects target, controls visible", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.locator(".react-flow__minimap")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Zoom In" })).toBeVisible();

  // Drag the Rooftop node: the snapshot becomes dirty (graph_pos changed).
  await dragSceneToFreeSpot(page, "rooftop");
  await expect(page.locator(".dirty")).toBeVisible();

  // Click the "Say hello" edge: it selects the target scene (Talk).
  await page.locator(".graph-edge-label", { hasText: "Say hello" }).click();
  await page.locator(".rail").getByRole("button", { name: "Scenes", exact: true }).click();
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
        params: { variable: "flag" },
        target: { kind: "story_field", sceneId: "rooftop", stepIndex: 3, field: "text" },
      },
      {
        severity: "error",
        kind: "theme_value",
        reason: "color",
        scene: null,
        step: null,
        field: "dialogue.box.color",
        message: "Theme colour test",
        params: { field: "dialogue.box.color", value: "red", allowed: "#rgb or #rrggbb" },
        target: { kind: "theme_field", path: "dialogue.box.color" },
      },
    ]);
    store.getState().setRuntimeIssues([
      {
        severity: "warning",
        kind: "cycle",
        reason: "runtime_stuck",
        scene: "talk",
        step: null,
        field: "runtime",
        message: "Runtime stuck test",
        params: { scene: "talk", scene_title: "Talking with Anna" },
        target: { kind: "story_scene", sceneId: "talk" },
      },
    ]);
  });

  await page.getByRole("button", { name: /Problems/ }).click();
  await expect(page.locator(".v2-problem-card", { hasText: "got stuck in scene" }).locator(".v2-repair")).toBeVisible();
  await expect(page.locator(".v2-problem-card", { hasText: "colour “red” isn’t valid" }).locator(".v2-repair")).toBeVisible();

  // Jump to the step's text field.
  await page.locator(".v2-problem-card", { hasText: "Variable “flag” is used here" }).locator(".v2-repair").click();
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
  await page.locator(".v2-problem-card", { hasText: "colour “red” isn’t valid" }).locator(".v2-repair").click();
  await expect(page.getByTestId("v2-inspector")).toHaveAttribute("data-owner", "game.dialogue.box");
  await expect(page.locator('.v2-inspector [data-setting-path="dialogue.box.color"].issue-focus')).toHaveCount(1);
  await expect(page.getByTestId("open-legacy-fields")).toHaveCount(0);
  await expect(page.locator("details.theme-section")).toHaveCount(0);

  // Runtime issue is listed in the same panel and jumps to its scene.
  await page.getByRole("button", { name: /Problems/ }).click();
  await page.locator(".v2-problem-card", { hasText: "got stuck in scene" }).locator(".v2-repair").click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Talking with Anna");
});

test("graph and scene editor navigate to each other, keeping the selection", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();

  // Double-click a node opens that scene in the scene editor.
  await page.getByTestId("scene-node-talk").dblclick();
  await expect(page.locator(".rail").getByRole("button", { name: "Scenes", exact: true })).toHaveClass(/active/);
  await expect(page.getByLabel("Scene title")).toHaveValue("Talking with Anna");

  // "Show on map" switches back, centres and selects the same node.
  await page.getByRole("button", { name: "Show on map" }).click();
  await expect(page.locator(".rail").getByRole("button", { name: "Map", exact: true })).toHaveClass(/active/);
  await expect(page.locator(".react-flow__node.selected")).toHaveCount(1);
  await expect(page.getByTestId("scene-node-talk")).toHaveClass(/selected/);
  await expect(page.getByRole("button", { name: "Open on the stage" })).toBeVisible();

  // The node's own button opens the scene too.
  await page.getByRole("button", { name: "Open on the stage" }).click();
  await expect(page.getByLabel("Scene title")).toHaveValue("Talking with Anna");
});

test("graph: condition on a choice edge is readable, long text is truncated with a tooltip", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await expect(page.getByRole("heading", { name: "Scenes" })).toBeVisible();

  await page.evaluate(() => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          snapshot: { project: { scenes: Record<string, unknown> } };
          setExit: (scene: string, exit: unknown) => void;
        };
      };
    }).__VN_EDITOR_STORE__;
    const state = store.getState();
    const scene = state.snapshot.project.scenes.rooftop as {
      exit: { type: string; options: { text: string; target: string }[] };
    };
    state.setExit("rooftop", {
      type: "choice",
      options: scene.exit.options.map((option, index) =>
        index === 0
          ? {
              ...option,
              condition: { all: [{ variable: "trust", op: "ge", value: 2 }] },
            }
          : option,
      ),
    });
  });

  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const caption = page.locator(".graph-edge-label", { hasText: "Say hello · tru…" });
  await expect(caption).toHaveCount(1);
  await expect(caption).toHaveAttribute("title", "Say hello · trust ≥ 2");
  await expect(page.locator(".react-flow__edge.conditional")).toHaveCount(2);

  // Arrange keeps the graph usable and saves positions.
  await page.getByRole("button", { name: "Arrange" }).click();
  await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
  await expect(page.locator(".dirty")).toBeVisible();
});


test("Arrange fits once: later selection and drag keep the user's zoom and pan", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await expect(page.getByTestId("scene-node-rooftop")).toBeVisible();
  await mapSettled(page);

  const positions = () =>
    page.evaluate(() => {
      const store = (window as unknown as {
        __VN_EDITOR_STORE__: { getState: () => { snapshot: { project: { scenes: Record<string, { graph_pos: { x: number; y: number } }> } } } };
      }).__VN_EDITOR_STORE__;
      return Object.fromEntries(
        Object.entries(store.getState().snapshot.project.scenes).map(([id, scene]) => [
          id,
          { x: Math.round(scene.graph_pos.x * 100) / 100, y: Math.round(scene.graph_pos.y * 100) / 100 },
        ]),
      );
    });
  const nodeTransforms = () =>
    page.locator(".react-flow__node").evaluateAll((nodes) => nodes.map((node) => (node as HTMLElement).style.transform));
  const nextFrames = () =>
    page.evaluate(() => new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve()))));

  const beforeArrange = await positions();
  const nodesBefore = await nodeTransforms();
  const viewport = page.locator(".react-flow__viewport");
  await page.getByRole("button", { name: "Arrange" }).click();
  await expect.poll(async () => JSON.stringify(await positions())).not.toBe(JSON.stringify(beforeArrange));
  const afterArrange = await positions();
  expect(
    Object.keys(afterArrange).some((id) => afterArrange[id].x !== beforeArrange[id]?.x || afterArrange[id].y !== beforeArrange[id]?.y),
  ).toBe(true);
  await expect.poll(nodeTransforms).not.toEqual(nodesBefore);
  // The arranged positions can share the old bounds, so the fitted viewport may
  // legitimately keep the same transform; wait for it to be stable, not changed.
  await nextFrames();
  await mapSettled(page);
  const arrangedViewport = await mapTransform(page);

  for (let index = 0; index < 3; index += 1) {
    await page.getByRole("button", { name: "Zoom In" }).click();
  }
  await expect.poll(() => mapTransform(page)).not.toBe(arrangedViewport);
  await mapSettled(page);
  const zoomed = await viewport.getAttribute("style");
  expect(zoomed).toContain("scale");

  // Selecting a node changes `nodes`; it must not re-run the Arrange fit.
  const hallway = page.getByTestId("scene-node-hallway");
  await hallway.click();
  await expect(hallway).toHaveClass(/selected/);
  await nextFrames();
  expect(await viewport.getAttribute("style")).toBe(zoomed);

  // Dragging also changes `nodes`; the viewport stays exactly where it was.
  const node = page.getByTestId("scene-node-talk");
  const beforeDrag = await positions();
  const talkTransform = await node.evaluate((element) => (element.closest(".react-flow__node") as HTMLElement).style.transform);
  const box = await node.boundingBox();
  if (!box) throw new Error("node not visible");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 40, box.y + box.height / 2 + 25, {
    steps: 6,
  });
  await page.mouse.up();
  await expect.poll(async () => JSON.stringify((await positions()).talk)).not.toBe(JSON.stringify(beforeDrag.talk));
  const afterDrag = await positions();
  expect(afterDrag.talk.x !== beforeDrag.talk.x || afterDrag.talk.y !== beforeDrag.talk.y).toBe(true);
  await expect.poll(() =>
    node.evaluate((element) => (element.closest(".react-flow__node") as HTMLElement).style.transform),
  ).not.toBe(talkTransform);
  await nextFrames();
  expect(await viewport.getAttribute("style")).toBe(zoomed);
});

test("jump step with a condition appears on the graph", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  await addStep(page, "jump");
  const jumpForm = panel(page);
  await jumpForm.getByLabel("Target scene").selectOption("talk");
  await jumpForm.getByLabel("Only when conditions hold").check();
  await jumpForm.getByRole("button", { name: "+ Condition" }).click();
  await expect(jumpForm.locator(".condition-row")).toHaveCount(1);
  await expect(page.getByTestId("strip-steps").getByRole("button").filter({ hasText: "Talking with Anna [if" })).toHaveCount(1);

  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  await expect(
    page.locator(".graph-edge-label.jump").filter({ hasText: "Met Anna" }),
  ).toHaveCount(2);
});

test("choice step supports continue and goto and draws a Goto edge", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();

  await addStep(page, "choice");
  await panel(page).getByTestId("stage-add-answer").click();
  const second = panel(page).getByTestId("stage-panel-answer-1");
  await second.getByTestId("stage-answer-input-1").fill("Leave");
  await second.locator('select[data-issue-field="options[1].then.goto"]').selectOption("talk");
  const condition = await addAnswerCondition(page, 1);
  await expect(condition.locator(".condition-row")).toHaveCount(1);
  await answerConditionField(page, 1).selectOption("met_anna");
  await expect(answerConditionField(page, 1)).toHaveValue("met_anna");
  await expect.poll(() => page.evaluate(() => {
    const s = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
    const steps = s.snapshot.project.scenes.rooftop.steps;
    const step = steps.find((x: any) => x.type === "choice");
    return step?.options?.length === 2 && Boolean(step.options[1].condition);
  })).toBe(true);

  await page.locator(".rail").getByRole("button", { name: "Map", exact: true }).click();
  const leave = page.locator(".graph-edge-label").filter({ hasText: "Leave · Met Ann…" });
  await expect(leave).toHaveCount(1);
  await expect(leave).toHaveAttribute("title", "Leave · Met Anna = yes");
});

test("jump and choice target errors focus their target selects", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.getByRole("heading", { name: "Scenes" }).waitFor();

  await page.evaluate(async () => {
    const store = (window as unknown as {
      __VN_EDITOR_STORE__: {
        getState: () => {
          mutateProject: (mutator: (project: unknown) => unknown) => void;
          validateNow: () => Promise<void>;
        };
      };
    }).__VN_EDITOR_STORE__;
    const state = store.getState();
    state.mutateProject((project) => {
      const value = project as {
        scenes: Record<string, { steps: unknown[] }>;
      };
      return {
        ...value,
        scenes: {
          ...value.scenes,
          rooftop: {
            ...value.scenes.rooftop,
            steps: [
              { type: "jump", id: "j_missing", to: "missing" },
              {
                type: "choice",
                id: "c_missing",
                options: [{ label: "Bad", then: { goto: "missing" } }],
              },
            ],
          },
        },
      };
    });
    await store.getState().validateNow();
  });

  await page.getByRole("button", { name: /Problems/ }).click();
  const jumpIssue = page
    .locator(".v2-problem-card", { hasText: /missing scene “missing”/ })
    .filter({ has: page.locator('.v2-repair[title$="· to"]') })
    .locator(".v2-repair")
    .first();
  await expect(jumpIssue).toBeVisible();
  await jumpIssue.click();
  await expect(page.locator('select[data-issue-field="to"]')).toBeFocused();

  await page.getByRole("button", { name: /Problems/ }).click();
  const choiceIssue = page
    .locator(".v2-problem-card", { hasText: /missing scene “missing”/ })
    .filter({ has: page.locator('.v2-repair[title$="· options[0].then.goto"]') })
    .locator(".v2-repair")
    .first();
  await expect(choiceIssue).toBeVisible();
  await choiceIssue.click();
  await expect(
    page.locator('select[data-issue-field="options[0].then.goto"]'),
  ).toBeFocused();
});
