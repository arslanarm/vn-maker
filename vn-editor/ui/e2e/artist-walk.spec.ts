/** The confusing spots of the artist walk (#7auctwe3, findings of #9mxrujpa). */
import { expect, test, type Page } from "@playwright/test";

async function openDemo(page: Page, locale: "en" | "ru" = "en") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.goto("/");
  await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
  await expect(page.locator(".v2-shell")).toBeVisible();
}

/** Other steps for the open scene; the other scenes stay. */
const setSteps = (page: Page, steps: unknown[]) =>
  page.evaluate((next) => {
    const { sceneId, mutateProject } = (window as any).__VN_EDITOR_STORE__.getState();
    const other = (project: any) => Object.keys(project.scenes).find((id) => id !== sceneId);
    mutateProject((project: any) => ({
      ...project,
      scenes: {
        ...project.scenes,
        [sceneId]: { ...project.scenes[sceneId], steps: JSON.parse(JSON.stringify(next).replaceAll("@self", sceneId).replaceAll("@other", other(project)!)) },
      },
    }));
  }, steps);

const steps = (page: Page) =>
  page.evaluate(() => {
    const { sceneId, snapshot } = (window as any).__VN_EDITOR_STORE__.getState();
    return snapshot.project.scenes[sceneId].steps as any[];
  });

const settled = (page: Page) => expect(page.locator('iframe[data-testid="preview-frame"]')).toHaveAttribute("data-still-settled", "1");

test("a long note about the still keeps to two rows (12)", async ({ page }) => {
  await openDemo(page);
  const choices = Array.from({ length: 12 }, (_, n) => [
    { type: "choice", id: `c${n}`, options: [{ label: "Leave", then: { goto: "@other" } }, { label: "Stay", then: "continue" }] },
    { type: "line", id: `l${n}`, text: `Line ${n}` },
  ]).flat();
  await setSteps(page, choices);
  await page.getByTestId("moment-23").click();
  await settled(page);
  const note = page.getByTestId("preview-assumed");
  await expect(note).toHaveAttribute("title", /moment 1,.*moment 23,/);
  const rows = await note.evaluate((node) => ({ inner: node.clientHeight, row: parseFloat(getComputedStyle(node).lineHeight) || parseFloat(getComputedStyle(node).fontSize) * 1.2, all: node.scrollHeight }));
  expect(rows.inner).toBeLessThan(rows.row * 2.6);
  expect(rows.all).toBeGreaterThan(rows.inner);
});

test("Enter, Alt+arrows and Esc work in the answers panel as its hint says (15)", async ({ page }) => {
  await openDemo(page);
  await setSteps(page, [
    { type: "line", id: "l1", text: "First" },
    { type: "choice", id: "c", options: [{ label: "One", then: "continue" }, { label: "Two", then: "continue" }] },
    { type: "line", id: "l2", text: "Last" },
  ]);
  await page.getByTestId("moment-1").click();
  const labels = async () => (await steps(page))[1].options.map((option: any) => option.label);
  const field = (index: number) => page.getByTestId(`stage-answer-input-${index}`);
  await page.locator('[data-stage-item="game.choice.0"]').focus();
  await field(0).click();
  await page.keyboard.press("Enter");
  await expect(field(1)).toBeFocused();
  await page.keyboard.type("New");
  await expect.poll(labels).toEqual(["One", "New", "Two"]);
  await page.keyboard.press("Alt+ArrowDown");
  await expect(field(2)).toBeFocused();
  await expect.poll(labels).toEqual(["One", "Two", "New"]);
  await page.keyboard.type("er");
  await expect.poll(labels).toEqual(["One", "Two", "Newer"]);
  await page.keyboard.press("Alt+ArrowUp");
  await page.keyboard.press("Alt+ArrowUp");
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(labels).toEqual(["Newer", "One", "Two"]);
  await expect(field(0)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(field(0)).not.toBeFocused();
});

test("the quick menu is dragged at once, also with the dialogue box selected (8)", async ({ page }) => {
  await openDemo(page);
  await page.getByRole("button", { name: "Screens", exact: true }).click();
  await page.getByTestId("strip-card-game").click();
  const player = page.locator('iframe[title="player-preview"]');
  await expect(player).toHaveAttribute("src", /screen=game/);
  await expect(player).toHaveAttribute("data-preview-ready", "1");
  const select = (id: string) => page.evaluate((next) => (window as any).__VN_EDITOR_STORE__.getState().setVisualSelectedId(next), id);
  const selected = page.getByTestId("visual-outline-selected");
  const theme = () => page.evaluate(() => {
    const { quick_bar, dialogue } = (window as any).__VN_EDITOR_STORE__.getState().snapshot.theme;
    return { bar: quick_bar?.positioning ?? null, box: dialogue?.box?.positioning ?? null };
  });
  const middle = async () => {
    const box = (await page.frameLocator('iframe[title="player-preview"]').locator('[data-mock-quick-button="auto"]').boundingBox())!;
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  };
  await select("game.dialogue.box");
  await expect(selected).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  await expect(page.getByTestId("visual-grab")).toBeVisible();
  const before = await theme();
  // A click still selects the button under it.
  let at = await middle();
  await page.mouse.click(at.x, at.y);
  await expect(selected).toHaveAttribute("data-visual-element-id", "game.quick.button.auto");
  await select("game.dialogue.box");
  await expect(selected).toHaveAttribute("data-visual-element-id", "game.dialogue.box");
  // The arrows go on moving the selected box, not the bar.
  at = await middle();
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 30, at.y - 60, { steps: 5 });
  await page.mouse.up();
  await expect(selected).toHaveAttribute("data-visual-element-id", "game.quick.inline");
  const after = await theme();
  expect(after.bar).not.toEqual(before.bar);
  expect(after.box).toEqual(before.box);
});

test("the tutorial's Show me takes hold of the quick menu itself (8)", async ({ page }) => {
  await page.goto("/");
  await page.getByTestId("welcome-start-tutorial").click();
  await page.getByTestId("tutorial-step-move_quick_bar").getByRole("button").first().click();
  await page.getByTestId("tutorial-show-move_quick_bar").click();
  await expect(page.getByTestId("visual-outline-selected")).toHaveAttribute("data-visual-element-id", "game.quick.inline");
});

for (const { locale, words } of [
  { locale: "en" as const, words: ["Jump", "Zone 1", "Answer 1", "Otherwise"] },
  { locale: "ru" as const, words: ["Переход", "Зона 1", "Ответ 1", "Иначе"] },
]) {
  test(`arrows on the Map are named in the editor's language (${locale}, 16)`, async ({ page }) => {
    await openDemo(page, locale);
    await setSteps(page, [
      { type: "hotspots", id: "h", complete: "manual", hotspots: [{ id: "hotspot_1", area: { type: "rect", x: 0.1, y: 0.1, w: 0.2, h: 0.2 }, then: { goto: "@other" } }] },
      { type: "choice", id: "c", options: [{ label: "", then: { goto: "@other" } }] },
      { type: "jump", id: "j", to: "@other" },
    ]);
    await page.evaluate(() => {
      const { sceneId, mutateProject } = (window as any).__VN_EDITOR_STORE__.getState();
      mutateProject((project: any) => {
        const other = Object.keys(project.scenes).find((id) => id !== sceneId)!;
        return { ...project, scenes: { ...project.scenes, [sceneId]: { ...project.scenes[sceneId], exit: { type: "branch", cases: [], default: other } } } };
      });
    });
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setTab("map"));
    for (const word of words) await expect(page.locator(".graph-edge-text", { hasText: word }).first()).toBeVisible();
    await expect(page.locator(".graph-edge-text", { hasText: /jump|default|hotspot|Option/ })).toHaveCount(0);
  });
}

test("the Map opened right after an edit draws its arrows, every time", async ({ page }) => {
  await openDemo(page);
  for (let times = 0; times < 8; times += 1) {
    await page.evaluate((n) => {
      const { sceneId, mutateProject, setTab } = (window as any).__VN_EDITOR_STORE__.getState();
      mutateProject((project: any) => ({ ...project, scenes: { ...project.scenes, [sceneId]: { ...project.scenes[sceneId], title: `Rooftop ${n}` } } }));
      setTab("map");
    }, times);
    await expect(page.locator(".graph-edge-text", { hasText: "Leave now" })).toBeVisible();
    await page.evaluate(() => (window as any).__VN_EDITOR_STORE__.getState().setTab("scenes"));
    await expect(page.locator(".graph-edge-text")).toHaveCount(0);
  }
});
