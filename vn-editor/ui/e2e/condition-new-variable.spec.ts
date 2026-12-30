import { expect, test, type Page } from "@playwright/test";
import { saveAndWait } from "./preview";
import { addAnswerCondition, addStep, answerConditionEditor, answerConditionField, panel, selectStepByText } from "./v2";

const NAME = "Нашла ключ";
const ID = "nashla_klyuch";
const WORDS = {
  en: { open: "Open demo project", project: "Project", scenes: "Scenes", save: "Save", saved: "Saved", create: "+ New", name: "New variable name", type: "New variable type", add: "Add", yes: "yes", no: "no", if: "if:", map: "Map", picked: `${NAME} (yes / no)`, display: `Variable display name ${ID}`, id: `Variable name ${ID}`, start: `Variable default ${ID}`, answers: /1 answer/ },
  ru: { open: "Открыть демо-проект", project: "Проект", scenes: "Сцены", save: "Сохранить", saved: "Сохранено", create: "+ Новая", name: "Имя новой переменной", type: "Тип новой переменной", add: "Добавить", yes: "да", no: "нет", if: "если:", map: "Карта", picked: `${NAME} (да / нет)`, display: `Отображаемое имя переменной ${ID}`, id: `Имя переменной ${ID}`, start: `Значение по умолчанию ${ID}`, answers: /1 ответ/ },
} as const;

type Store = { getState: () => any };
const store = <T>(page: Page, read: string) =>
  page.evaluate((body) => {
    const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
    return new Function("state", `return ${body}`)(state);
  }, read) as Promise<T>;
const variables = (page: Page) => store<any[]>(page, "state.snapshot.project.meta.variables");
const answerCondition = (page: Page) =>
  store<any>(page, "state.snapshot.project.scenes.rooftop.steps.find((step) => step.type === 'choice')?.options[0].condition ?? null");

async function openChoice(page: Page, lang: "en" | "ru") {
  const words = WORDS[lang];
  await page.setViewportSize({ width: 1280, height: 800 });
  await page.addInitScript((locale) => localStorage.setItem("vn-editor-locale", locale), lang);
  await page.goto("/");
  await page.getByRole("button", { name: words.open }).click();
  await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
  await addStep(page, "choice");
  return addAnswerCondition(page, 0);
}

for (const lang of ["en", "ru"] as const) {
  const words = WORDS[lang];

  test(`a condition adds a variable named in any language; Project, save and reopen keep it (${lang})`, async ({ page }) => {
    const editor = await openChoice(page, lang);
    // No variable yet: nothing to compare with.
    await expect(editor.locator(".condition-row select")).toHaveCount(1);
    await expect(editor.locator(".condition-row input")).toHaveCount(0);
    // WebKitGTK draws no "…" in a native list box: this one has its own look.
    const list = editor.locator(".variable-select > select");
    await expect(list).toHaveCSS("appearance", "none");
    await expect(list).toHaveCSS("text-overflow", "ellipsis");
    await expect(list).toHaveCSS("background-image", /^url/);
    await expect(editor.getByRole("radio")).toHaveCount(0);

    await editor.getByRole("button", { name: words.create, exact: true }).click();
    const name = editor.getByLabel(words.name);
    const add = editor.getByRole("button", { name: words.add, exact: true });
    await expect(name).toBeFocused();
    await expect(add).toBeDisabled();
    // The name has its own full row; type and Add stand under it.
    const nameBox = (await name.boundingBox())!;
    expect(nameBox.width).toBeGreaterThanOrEqual(200);
    for (const control of [editor.getByLabel(words.type), add]) {
      expect((await control.boundingBox())!.y).toBeGreaterThanOrEqual(nameBox.y + nameBox.height);
    }
    await name.fill(NAME);
    await add.click();

    // The condition uses it at once, with yes/no.
    await expect(answerConditionField(page, 0)).toHaveValue(ID);
    await expect(answerConditionField(page, 0)).toBeFocused();
    await expect(answerConditionField(page, 0).locator("option:checked")).toHaveText(words.picked);
    await expect(editor.getByRole("radio")).toHaveText([words.yes, words.no]);
    // "Show only if the key was found": it starts at yes; the variable itself at no.
    await expect(editor.getByRole("radio", { name: words.yes, exact: true })).toHaveAttribute("aria-checked", "true");
    const condition = { all: [{ variable: ID, op: "eq", value: true }] };
    await expect.poll(() => answerCondition(page)).toEqual(condition);

    // Folded and on the map: always the name, never the ID.
    await panel(page).locator('select[data-issue-field="options[0].then.goto"]').selectOption("talk");
    await panel(page).getByTestId("stage-answer-condition-0").click();
    const summary = panel(page).getByTestId("stage-answer-condition-summary-0");
    await expect(summary).toHaveText(`${words.if} ${NAME} = ${words.yes}`);
    await expect(panel(page)).not.toContainText(ID);
    await page.locator(".rail").getByRole("button", { name: words.map, exact: true }).click();
    const edge = page.locator(`.graph-edge-label[title*="${NAME}"]`);
    await expect(edge).toHaveAttribute("title", new RegExp(`${NAME} = ${words.yes}$`));
    await expect(page.locator(`.graph-edge-label[title*="${ID}"]`)).toHaveCount(0);

    const inProject = async () => {
      await page.locator(".rail").getByRole("button", { name: words.project, exact: true }).click();
      await expect(page.getByLabel(words.display)).toHaveValue(NAME);
      await expect(page.getByLabel(words.id, { exact: true })).toHaveValue(ID);
      await expect(page.getByLabel(words.start).locator("option")).toHaveText([words.yes, words.no]);
      await expect(page.getByLabel(words.start)).toHaveValue("false");
    };
    await inProject();

    await saveAndWait(page, () => page.getByRole("button", { name: words.save, exact: true }).click());
    await page.evaluate(async () => {
      const state = (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState();
      await state.openPath(state.snapshot.path);
    });
    await inProject();
    await expect.poll(() => answerCondition(page)).toEqual(condition);
    await page.locator(".rail").getByRole("button", { name: words.scenes, exact: true }).click();
    await page.locator(".scene-list").getByRole("button", { name: /Rooftop/ }).click();
    await selectStepByText(page, words.answers);
    await answerConditionEditor(page, 0);
    await expect(answerConditionField(page, 0).locator("option:checked")).toHaveText(words.picked);
  });
}

test("a number variable starts as a number; the same name gets another ID; one Undo takes both back", async ({ page }) => {
  const editor = await openChoice(page, "en");
  const before = (await variables(page)).length;
  const add = async (kind: string) => {
    await editor.getByRole("button", { name: "+ New", exact: true }).click();
    await editor.getByLabel("New variable type").selectOption(kind);
    await editor.getByLabel("New variable name").fill("Ключи");
    await editor.getByLabel("New variable name").press("Enter");
  };
  await add("int");
  await expect(answerConditionField(page, 0)).toHaveValue("klyuchi");
  await expect(editor.locator('input[type="number"]')).toHaveValue("0");
  await expect.poll(() => answerCondition(page)).toEqual({ all: [{ variable: "klyuchi", op: "eq", value: 0 }] });

  await add("text");
  await expect(answerConditionField(page, 0)).toHaveValue("klyuchi_2");
  await expect.poll(() => answerCondition(page)).toEqual({ all: [{ variable: "klyuchi_2", op: "eq", value: "" }] });

  await page.evaluate(() => (window as unknown as { __VN_EDITOR_STORE__: Store }).__VN_EDITOR_STORE__.getState().undo());
  await expect.poll(async () => (await variables(page)).length).toBe(before + 1);
  await expect.poll(() => answerCondition(page)).toEqual({ all: [{ variable: "klyuchi", op: "eq", value: 0 }] });
});

test("Remember something takes a new variable the same way; Escape closes the form", async ({ page }) => {
  await openChoice(page, "en");
  await addStep(page, "set");
  const form = panel(page);
  await form.getByRole("button", { name: "+ New", exact: true }).click();
  await form.getByLabel("New variable name").press("Escape");
  await expect(form.getByLabel("New variable name")).toHaveCount(0);
  await form.getByRole("button", { name: "+ New", exact: true }).click();
  await form.getByLabel("New variable name").fill(NAME);
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await expect(form.locator('[data-issue-field="variable"]')).toHaveValue(ID);
  await expect(form.locator('[data-issue-field="value"] option')).toHaveText(["yes", "no"]);
  // Only a condition starts at yes: a remembered value keeps the variable's default.
  await expect(form.locator('[data-issue-field="value"]')).toHaveValue("false");
  expect((await variables(page)).at(-1)).toMatchObject({ id: ID, name: NAME, kind: "bool", default: false });
});
