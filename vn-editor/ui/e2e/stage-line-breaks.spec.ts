import { expect, test, type Locator, type Page } from "@playwright/test";

// #vc6auts6 (finding 19): the field a line is typed in breaks its rows where
// the game does: at spaces only, never after a hyphen or a dash, and a text
// without spaces after any letter.

type Step = { id: string; type: string; text?: string; speaker?: string; options?: Array<{ label: string; then: unknown }> };
type Store = {
  getState(): {
    sceneId: string;
    mutateProject(f: (p: never) => unknown): void;
  };
};

async function openScene(page: Page, text: string, answer = "Stay") {
  await page.goto("/");
  await page.getByRole("button", { name: "Open demo project" }).click();
  await page.waitForFunction(() => Boolean((window as unknown as { __VN_EDITOR_STORE__?: Store }).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(([line, label]) => {
    const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    mutateProject((project: never) => {
      const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
      const steps: Step[] = [
        ...all.scenes[sceneId].steps.filter((step) => step.type === "background").slice(0, 1),
        { type: "line", id: "one", speaker: "anna", text: line },
        { type: "choice", id: "ask", options: [{ label, then: "continue" }, { label: "Leave", then: "continue" }] },
      ];
      return { ...all, scenes: { ...all.scenes, [sceneId]: { ...all.scenes[sceneId], steps } } };
    });
  }, [text, answer]);
  await page.getByTestId("moment-0").click();
  await expect(page.getByTestId("story-stage")).toHaveAttribute("data-stage-mode", "live", { timeout: 30_000 });
}

async function typeInLine(page: Page) {
  await page.locator('[data-stage-item="game.dialogue.text"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("stage-text")).toHaveAttribute("data-ready", "true");
  return page.locator(".stage-text-field");
}

/** The rows the field shows, and the rows the player's own rule makes of the
 * same letters (`vn-player/src/rich_layout.rs`), from each letter's width. */
const rows = (field: Locator) =>
  field.evaluate((node: HTMLElement) => {
    const text = node.textContent ?? "";
    const letters: Array<{ char: string; width: number; top: number }> = [];
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    const range = document.createRange();
    while (walker.nextNode()) {
      const part = walker.currentNode as Text;
      const style = getComputedStyle(part.parentElement!);
      const probe = document.createElement("span");
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:pre;font-kerning:none;text-rendering:geometricPrecision`;
      Object.assign(probe.style, { fontFamily: style.fontFamily, fontSize: style.fontSize, fontWeight: style.fontWeight, fontStyle: style.fontStyle });
      document.body.append(probe);
      for (let at = 0; at < part.data.length; at += 1) {
        range.setStart(part, at);
        range.setEnd(part, at + 1);
        const box = Array.from(range.getClientRects()).pop();
        probe.textContent = part.data[at].repeat(20);
        letters.push({ char: part.data[at], width: probe.getBoundingClientRect().width / 20, top: Math.round(box?.top ?? 0) });
      }
      probe.remove();
    }
    const shown: string[] = [];
    let top: number | null = null;
    for (const letter of letters) {
      if (letter.char === "\n") { top = null; continue; }
      if (letter.char !== " " && (top === null || Math.abs(letter.top - top) > 8)) {
        shown.push("");
        top = letter.top;
      }
      if (shown.length > 0) shown[shown.length - 1] += letter.char;
    }
    const max = parseFloat(node.style.width);
    const expected: string[] = [];
    let row: typeof letters = [];
    const size = () => row.reduce((sum, letter) => sum + letter.width, 0);
    const push = (part: typeof letters) => expected.push(part.map((letter) => letter.char).join("").trimEnd());
    for (const letter of letters) {
      if (letter.char === "\n") { push(row); row = []; continue; }
      if (letter.char === " " && row.length === 0) continue;
      if (row.length > 0 && letter.char !== " " && size() + letter.width > max) {
        const space = row.map((item) => item.char).lastIndexOf(" ");
        push(space < 0 ? row : row.slice(0, space));
        row = space < 0 ? [] : row.slice(space + 1);
      }
      row.push(letter);
    }
    push(row);
    return { text, shown: shown.map((line) => line.trimEnd()), expected };
  });

const RU = "Там какой-то свет — кто-нибудь его видит? Где-то далеко-далеко, из-за тумана, по-прежнему горит чей-то огонь. ";
const JA = "灯台の光が、霧の向こうに見えた。「本当に?」と彼女は言った。";

const LINES: Record<string, string[]> = {
  // A word longer at each step moves the hyphens and dashes over the end of a row.
  "hyphens and dashes": Array.from({ length: 12 }, (_, at) => `${"о".repeat(at + 1)} ${RU}`.trim()),
  "a dash without spaces": Array.from({ length: 8 }, (_, at) => `${"о".repeat(at + 1)} ${"туман—огонь—берег ".repeat(9)}`.trim()),
  "no spaces at all": [JA.repeat(4), `Анна: ${JA.repeat(4)} — да.`, `${"https://example.com/a-b-c/".repeat(9)}`],
  "letters of different styles in one word": Array.from({ length: 6 }, (_, at) => `${"о".repeat(at + 1)} ${"{b}какой{/b}-{i}то{/i} свет ".repeat(12)}`.trim()),
};

for (const [name, lines] of Object.entries(LINES)) {
  test(`the field breaks its rows where the game does: ${name}`, async ({ page }) => {
    await openScene(page, lines[0]);
    const field = await typeInLine(page);
    for (const line of lines) {
      await page.evaluate((text) => {
        const { sceneId, mutateProject } = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
        mutateProject((project: never) => {
          const all = project as unknown as { scenes: Record<string, { steps: Step[] }> };
          const steps = all.scenes[sceneId].steps.map((step) => (step.id === "one" ? { ...step, text } : step));
          return { ...all, scenes: { ...all.scenes, [sceneId]: { ...all.scenes[sceneId], steps } } };
        });
      }, line);
      await expect(field).toHaveText(line.replace(/\{[^}]*\}/g, ""));
      const { shown, expected } = await rows(field);
      expect(expected.length).toBeGreaterThan(1);
      expect(shown).toEqual(expected);
    }
  });
}

test("typing keeps the rows and the caret with the letters", async ({ page }) => {
  await openScene(page, "Там");
  const field = await typeInLine(page);
  await page.keyboard.type(` ${RU}${RU}`.trimEnd());
  await expect(field).toHaveText(`Там ${RU}${RU}`.trimEnd());
  const typed = await rows(field);
  expect(typed.shown).toEqual(typed.expected);
  // The caret stands after the last letter, on the last row.
  const caret = (await page.getByTestId("stage-caret").boundingBox())!;
  const last = await field.evaluate((node) => {
    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let text: Text | null = null;
    while (walker.nextNode()) text = walker.currentNode as Text;
    const range = document.createRange();
    range.setStart(text!, text!.data.length - 1);
    range.setEnd(text!, text!.data.length);
    const box = range.getBoundingClientRect();
    return { right: box.right, top: box.top };
  });
  expect(Math.abs(caret.x - last.right)).toBeLessThan(2);
  expect(Math.abs(caret.y - last.top)).toBeLessThan(2);
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Home");
  await page.keyboard.type("О ");
  const edited = await rows(field);
  expect(edited.shown).toEqual(edited.expected);
});

test("a centred answer with a word longer than its button keeps every row in the middle", async ({ page }) => {
  await openScene(page, "Line", `Да ${"灯台の光が、霧の向こうに見えた。".repeat(4)}`);
  await page.getByTestId("moment-1").click();
  await page.locator('[data-stage-item="game.choice.0"]').focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("stage-answer-text")).toHaveAttribute("data-ready", "true");
  const field = page.locator(".stage-text-field");
  const { shown, expected } = await rows(field);
  expect(shown).toEqual(expected);
  expect(shown[0]).toBe("Да");
  const off = await field.evaluate((node: HTMLElement) => {
    const word = node.querySelector("stage-word")!.getBoundingClientRect();
    const box = node.getBoundingClientRect();
    return word.left + word.width / 2 - (box.left + parseFloat(node.style.paddingLeft) + parseFloat(node.style.width) / 2);
  });
  expect(Math.abs(off)).toBeLessThan(1);
});
