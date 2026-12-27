// #bv6e5jhp + #chg7frkn: a choice whose condition hides every answer still
// takes the stage (each answer dimmed with its "hidden" mark), so the ghost
// dialogue box must not appear over it: as a step and as the scene's end.
import { expect, test, type Page } from "@playwright/test";

type Lang = "en" | "ru";
type Home = "step" | "exit";
type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
type Setup = { home: Home; needsKey: boolean[]; found?: boolean; name?: string; endsWithChoice?: boolean };

const words = {
  en: { open: "Open demo project", answer: (n: number) => `Answer ${n}`, hiddenIf: (what: string) => `hidden · if ${what}`, hidden: "hidden", yes: "yes", ifTag: "if" },
  ru: { open: "Открыть демо-проект", answer: (n: number) => `Ответ ${n}`, hiddenIf: (what: string) => `скрыт · если ${what}`, hidden: "скрыт", yes: "да", ifTag: "если" },
} as const;
const LABELS = ["First", "Second", "Third"];

const buttons = (page: Page) => page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-choices > div");
const mark = (page: Page, index: number) => page.getByTestId(`stage-answer-hidden-${index}`);

/** Rooftop with a choice (its own step, or the scene's end); `needsKey` says
 * which answers are shown only when the key is found. */
async function choice(page: Page, lang: Lang, setup: Setup) {
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: words[lang].open }).click();
  await page.waitForFunction(() => Boolean((window as unknown as Win).__VN_EDITOR_STORE__?.getState().sceneId));
  await page.evaluate(({ setup, LABELS }) => {
    const state = (window as unknown as Win).__VN_EDITOR_STORE__.getState();
    state.selectScene("rooftop");
    state.mutateProject((project: any) => {
      const rooftop = project.scenes.rooftop;
      const when = (at: number) => (setup.needsKey[at] ? { condition: { all: [{ variable: "found_key", op: "eq", value: true }] } } : {});
      const steps = [...rooftop.steps];
      if (setup.found) steps.push({ type: "set", id: "found", variable: "found_key", value: true });
      if (setup.home === "step" || setup.endsWithChoice) steps.push({ type: "choice", id: "pick", options: LABELS.map((label, at) => ({ label: setup.endsWithChoice ? `Step ${label}` : label, then: "continue", ...when(at) })) });
      const exit = setup.home === "exit"
        ? { type: "choice", options: LABELS.map((text, at) => ({ text, target: "hallway", ...when(at) })) }
        : { type: "end" };
      const variables = [...(project.meta.variables ?? []), { id: "found_key", name: setup.name ?? "Key", kind: "bool", default: false }];
      return { ...project, meta: { ...project.meta, variables }, scenes: { ...project.scenes, rooftop: { ...rooftop, steps, exit } } };
    });
  }, { setup, LABELS });
  const cards = page.locator('[data-testid^="moment-col-"]');
  await expect(cards).not.toHaveCount(0);
  await page.getByTestId(`moment-${(await cards.count()) - 1}`).click();
  await expect(buttons(page)).toHaveText(LABELS, { timeout: 15_000 });
  await expect(page.locator('[data-stage-item^="game.choice."]')).toHaveCount(3, { timeout: 15_000 });
}

for (const lang of ["en", "ru"] as const) {
  for (const home of ["step", "exit"] as const) {
    test(`${lang}: no ghost line over a choice (${home}) with every answer hidden`, async ({ page }) => {
      await choice(page, lang, { home, needsKey: [true, true, true] });
      for (const index of [0, 1, 2]) await expect(mark(page, index)).toBeAttached();
      await expect(page.getByTestId("stage-ghost-line")).toHaveCount(0);
    });
  }
}
