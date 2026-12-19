// #uda4n6az: the hotspot panel per §13.2 (designer's 3a–3e and 5), en and ru.
import { expect, test, type Page } from "@playwright/test";
import { addStep, panel } from "./v2";

const TEXT = {
  en: {
    open: "Open demo project",
    zone: (n: number) => `Zone ${n}`,
    tooltip: "Tooltip",
    note: "Players see the tooltip; it also labels the zone here.",
    up: "Up",
    down: "Down",
    points: (n: number) => `Points (${n})`,
    frame: "Position and size",
    units: "Arrows: 1 %, with Shift — 10 %",
    addPoint: (n: number) => `+ Point (${n}/64)`,
    left: "Left",
    complete: "Completion",
    manual: "Manual (continue/exit when clicked)",
    allRequired: "All required hotspots",
    transitions: (n: number) => `Transitions (${n})`,
    same: "Transitions: same as the whole game",
    changed: "Transitions: Zones appear — Fade · 0.6 s",
    zonesAppear: "Zones appear",
    hover: "Hover image",
    view: "View change",
    every: "Use for every zone appearance",
    wrote: "Now the zones of every moment appear this way",
    add: "+ Hotspot",
    typed: "0.6",
    other: "0,6",
    percent: "12.5",
    percentShown: "12.5",
    details: "Details for bug reports",
    views: "Multiple views…",
  },
  ru: {
    open: "Открыть демо-проект",
    zone: (n: number) => `Зона ${n}`,
    tooltip: "Подсказка",
    note: "Подсказку видит игрок, она же подпись зоны здесь.",
    up: "Выше",
    down: "Ниже",
    points: (n: number) => `Точки (${n})`,
    frame: "Место и размер",
    units: "Стрелки: 1 %, с Shift — 10 %",
    addPoint: (n: number) => `+ Точка (${n}/64)`,
    left: "Слева",
    complete: "Завершение",
    manual: "Вручную (переход по действию)",
    allRequired: "Все обязательные зоны",
    transitions: (n: number) => `Переходы (${n})`,
    same: "Переходы: как во всей игре",
    changed: "Переходы: Появление зон — Затухание · 0,6 с",
    zonesAppear: "Появление зон",
    hover: "Картинка при наведении",
    view: "Смена вида",
    every: "Для всех появлений зон",
    wrote: "Теперь так появляются зоны во всех моментах",
    add: "+ Активная зона",
    typed: "0,6",
    other: "0.6",
    percent: "12,5",
    percentShown: "12,5",
    details: "Подробности для сообщения об ошибке",
    views: "Несколько ракурсов…",
  },
} as const;

type Win = { __VN_EDITOR_STORE__: { getState: () => any } };
const hotspotsStep = (page: Page) =>
  page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.project.scenes.rooftop.steps.find((s: { type: string }) => s.type === "hotspots"));
const theme = (page: Page) => page.evaluate(() => (window as unknown as Win).__VN_EDITOR_STORE__.getState().snapshot.theme);

async function open(page: Page, locale: "en" | "ru") {
  await page.addInitScript((lang) => localStorage.setItem("vn-editor-locale", lang), locale);
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await expect(page.getByTestId("moment-strip")).toBeVisible();
  await addStep(page, "hotspots");
  await expect(page.locator(".stage-hotspots")).toBeVisible();
}

/** Draw a free shape on the stage with the toolbar; it becomes the chosen zone. */
async function drawFreeShape(page: Page, fx: number, fy: number) {
  const box = (await page.getByTestId("hotspot-edit-overlay").boundingBox())!;
  await page.getByTestId("hotspot-tool-free").click();
  const cx = box.x + box.width * fx;
  const cy = box.y + box.height * fy;
  await page.mouse.move(cx, cy - 50);
  await page.mouse.down();
  for (const [dx, dy] of [[50, -25], [70, 15], [50, 60], [0, 70], [-50, 35], [-55, -15]]) await page.mouse.move(cx + dx, cy + dy, { steps: 3 });
  await page.mouse.up();
}

for (const locale of ["en", "ru"] as const) {
  const text = TEXT[locale];

  test(`3a–3d (${locale}): plain zone names, points in % in a closed fold, no duplicate tools, ↑/↓ named and 26 px, the chosen zone is a normal card`, async ({ page }) => {
    await open(page, locale);
    const add = panel(page).getByTestId("add-hotspot-hotspots");
    await expect(add).toHaveText(text.add);
    await add.click();
    await drawFreeShape(page, 0.6, 0.45);
    await expect.poll(async () => (await hotspotsStep(page)).hotspots.length).toBe(2);

    // 3a: «Zone 1, 2…» by order on the cards and on the stage; no ids anywhere but Details.
    const card = (i: number) => panel(page).getByTestId(`hotspot-hotspots[${i}]`);
    await expect(card(0).locator(".hotspot-card-name")).toHaveText(text.zone(1));
    await expect(card(1).locator(".hotspot-card-name")).toHaveText(text.zone(2));
    await expect(page.locator(".hotspot-zone-name")).toHaveText([text.zone(1), text.zone(2)]);
    await expect(page.getByTestId("hotspot-edit-overlay")).not.toContainText("hotspot_");
    expect(await page.locator(".stage-hotspots").innerText()).not.toContain("hotspot_");
    for (const input of await panel(page).locator(".stage-hotspots input").all()) expect(await input.inputValue()).not.toMatch(/hotspot_/);
    const fields = panel(page).getByTestId("hotspot-fields");
    const details = fields.getByTestId("details-fold");
    await expect(details.locator("summary")).toHaveText(text.details);
    await details.locator("summary").click();
    await expect(details.getByTestId("details-text")).toContainText("id: hotspot_2");
    // The hint follows the number on the card and on the stage: «Zone 2 · Door»,
    // plain (no markup) and on one line; a long one ends in … with the full text in the title.
    await expect(fields.locator(".hotspot-note")).toHaveText(text.note);
    await fields.getByLabel(text.tooltip).fill("{b}Door{/b}");
    await expect(card(1).locator(".hotspot-card-name")).toHaveText(`${text.zone(2)} · Door`);
    await expect(page.locator(".hotspot-zone-name").nth(1)).toHaveText(`${text.zone(2)} · Door`);
    const long = "The heavy oak door at the far end of the corridor";
    await fields.getByLabel(text.tooltip).fill(long);
    const name = card(1).locator(".hotspot-card-name");
    await expect(name).toHaveAttribute("title", `${text.zone(2)} · ${long}`);
    expect(await name.evaluate((n) => n.scrollWidth > n.clientWidth && getComputedStyle(n).textOverflow === "ellipsis" && n.getBoundingClientRect().height < 20)).toBe(true);
    await fields.getByLabel(text.tooltip).fill("Door");

    // 3c: no draw / take tools in the panel (the stage toolbar has them).
    for (const id of ["hotspot-draw-rect", "hotspot-draw-polygon", "hotspot-stamp-sprite", "hotspot-stamp-insert"]) await expect(page.getByTestId(id)).toHaveCount(0);
    // Order decides which zone takes the click, so ↑/↓ stay: named, 26 px icons.
    const up = card(1).getByRole("button", { name: text.up });
    await expect(up).toHaveAttribute("title", text.up);
    await expect(card(0).getByRole("button", { name: text.down })).toBeVisible();
    expect(await up.evaluate((n) => [n.getBoundingClientRect().width, n.getBoundingClientRect().height])).toEqual([26, 26]);
    await up.click();
    await expect.poll(async () => (await hotspotsStep(page)).hotspots.map((h: { tooltip?: string }) => h.tooltip ?? null)).toEqual(["Door", null]);
    await expect(card(0)).toHaveClass(/selected/);
    // N is the order: the moved zone is «Zone 1 · Door» now.
    await expect(card(0).locator(".hotspot-card-name")).toHaveText(`${text.zone(1)} · Door`);
    await expect(card(1).locator(".hotspot-card-name")).toHaveText(text.zone(2));
    await expect(card(0).getByRole("button", { name: text.up })).toBeDisabled();

    // 3d: no blue frame around the panel; the chosen zone is a normal selected card.
    const frame = await page.locator(".stage-hotspots").evaluate((n) => getComputedStyle(n).boxShadow + "|" + getComputedStyle(n).outlineStyle);
    expect(frame).toBe("none|none");
    const chosen = await card(0).evaluate((n) => ({ shadow: getComputedStyle(n).boxShadow, border: getComputedStyle(n).borderTopColor, bg: getComputedStyle(n).backgroundColor }));
    expect(chosen).toEqual({ shadow: "none", border: "rgb(58, 58, 62)", bg: "rgb(55, 55, 59)" });
    await expect(fields.locator(".hotspot-item, [class*=outline]")).toHaveCount(0);

    // 3b: a closed «Points (N)» fold: values in %, the units line, «+ Point» inside.
    const fold = fields.getByTestId("hotspot-points");
    const n = (await hotspotsStep(page)).hotspots[0].area.points.length;
    await expect(fold.locator("summary")).toHaveText(text.points(n));
    await expect(fold).not.toHaveAttribute("open", "");
    await expect(fields.getByTestId("hotspot-add-point")).toHaveCount(0);
    await fold.locator("summary").click();
    await expect(fold).toContainText(text.units);
    await expect(fields.getByTestId("hotspot-add-point")).toHaveText(text.addPoint(n));
    const x0 = fold.getByLabel("X 1");
    const stored = (await hotspotsStep(page)).hotspots[0].area.points[0].x;
    await expect(x0).toHaveValue(String(Math.round(stored * 1000) / 10).replace(".", locale === "ru" ? "," : "."));
    await x0.fill(text.percent);
    await x0.press("Enter");
    await expect.poll(async () => (await hotspotsStep(page)).hotspots[0].area.points[0].x).toBe(0.125);
    await expect(x0).toHaveValue(text.percentShown);
    // Arrows: 1 %, with Shift 10 %.
    await x0.press("ArrowUp");
    await expect.poll(async () => (await hotspotsStep(page)).hotspots[0].area.points[0].x).toBe(0.135);
    await x0.press("Shift+ArrowDown");
    await expect.poll(async () => (await hotspotsStep(page)).hotspots[0].area.points[0].x).toBe(0.035);
    await fields.getByTestId("hotspot-add-point").click();
    await expect(fold.locator("summary")).toHaveText(text.points(n + 1));

    // A rectangle zone has the same fold as «Position and size».
    await card(1).locator(".hotspot-card-main").click();
    const rect = panel(page).getByTestId("hotspot-fields").getByTestId("hotspot-points");
    await expect(rect.locator("summary")).toHaveText(text.frame);
    await expect(rect.getByLabel(text.left)).toHaveValue("10");
  });

  test(`3e and 5 (${locale}): §13.2 order and sizes; «Completion» never cut; «Transitions» uses the R8 effect panel`, async ({ page }) => {
    await open(page, locale);
    await panel(page).getByTestId("add-hotspot-hotspots").click();
    const section = page.locator(".stage-hotspots");

    // 3e: header + scope note → cards → chosen zone → Completion → Transitions → + zone → footer.
    const order = await section.evaluate((root) => {
      const pick = (selector: string) => root.querySelector(selector);
      const parts = [".stage-panel-head", ".v2-scope", ".hotspot-cards", "[data-testid=hotspot-fields]", ".hotspot-complete", "[data-testid=hotspot-transitions]", "[data-testid=add-hotspot-hotspots]", "[data-testid=stage-delete-step]"].map(pick);
      return parts.every((node, i) => node && (i === 0 || (parts[i - 1]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0));
    });
    expect(order).toBe(true);
    // Labels 12 px, rows 24 px, buttons 26 px.
    const fields = panel(page).getByTestId("hotspot-fields");
    expect(await fields.locator(".hotspot-label").first().evaluate((n) => getComputedStyle(n).fontSize)).toBe("12px");
    expect(await fields.getByLabel(text.tooltip).evaluate((n) => n.getBoundingClientRect().height)).toBe(24);
    expect(await panel(page).getByTestId("add-hotspot-hotspots").evaluate((n) => n.getBoundingClientRect().height)).toBe(26);

    // «Completion»: two full-width segments, the text never cut.
    const complete = section.locator(".hotspot-complete");
    await expect(complete.locator(".hotspot-label")).toHaveText(text.complete);
    const segments = complete.getByRole("radio");
    await expect(segments).toHaveText([text.manual, text.allRequired]);
    const fit = await complete.evaluate((root) => {
      const group = root.querySelector(".v2-segments")!.getBoundingClientRect();
      const css = getComputedStyle(root.querySelector(".v2-segments")!);
      const inner = group.width - parseFloat(css.paddingLeft) - parseFloat(css.paddingRight) - parseFloat(css.borderLeftWidth) - parseFloat(css.borderRightWidth);
      return [...root.querySelectorAll<HTMLElement>(".v2-segment")].map((n) => n.scrollWidth <= n.clientWidth && Math.abs(n.getBoundingClientRect().width - inner) <= 1);
    });
    expect(fit).toEqual([true, true]);
    await segments.nth(1).click();
    await expect.poll(async () => (await hotspotsStep(page)).complete).toBe("all_required");

    // 5: «Transitions (2)», closed; says the game's usual ones.
    const fold = section.getByTestId("hotspot-transitions");
    await expect(fold.locator(".hotspot-transitions-title")).toHaveText(text.transitions(2));
    await expect(fold.getByTestId("hotspot-transitions-line")).toHaveText(text.same);
    await expect(fold.getByTestId("effect-panel")).toHaveCount(0);
    await fold.locator("summary").click();
    // R8's effect panel, one per transition, with 12 px headings; no ms, no «Theme: …» selects.
    await expect(fold.locator(".hotspot-transition h3")).toHaveText([text.zonesAppear, text.hover]);
    await expect(fold.getByTestId("effect-panel")).toHaveCount(2);
    await expect(fold.locator("select")).toHaveCount(0);
    await expect(fold).not.toContainText(/\bms\b|мс/);
    const appear = fold.locator('[data-effect="zonesIn"]');
    await appear.locator('[data-kind="fade"]').click();
    const time = appear.locator("[data-testid=effect-time] input.v2-number");
    // Both decimal marks are read; the field shows the language's own.
    await time.fill(text.other);
    await time.press("Enter");
    await expect.poll(async () => (await hotspotsStep(page)).appear_transition).toEqual({ kind: "fade", duration_ms: 600 });
    await time.fill(text.typed);
    await time.press("Enter");
    await expect(time).toHaveValue(text.typed);
    await fold.locator("summary").click();
    await expect(fold.getByTestId("hotspot-transitions-line")).toHaveText(text.changed);

    // «Use for every …» writes the theme's hotspots default and drops the step's own, with the violet note.
    await fold.locator("summary").click();
    const every = appear.getByTestId("effect-every");
    await expect(every).toHaveText(text.every);
    await every.click();
    await expect(appear.getByTestId("effect-every-note")).toContainText(text.wrote);
    await expect.poll(async () => (await theme(page))?.hotspots?.appear_transition?.kind).toBe("fade");
    await expect.poll(async () => (await hotspotsStep(page)).appear_transition ?? null).toBeNull();
    await fold.locator("summary").click();
    await expect(fold.getByTestId("hotspot-transitions-line")).toHaveText(text.same);

    // With several views: «Transitions (3)» and «View change».
    await section.getByRole("button", { name: text.views }).click();
    await expect(fold.locator(".hotspot-transitions-title")).toHaveText(text.transitions(3));
    await fold.locator("summary").click();
    await expect(fold.locator(".hotspot-transition h3")).toHaveText([text.zonesAppear, text.hover, text.view]);
  });

  test(`Problems → Fix on a zone (${locale}) chooses that zone and opens its numbers`, async ({ page }) => {
    await open(page, locale);
    const add = panel(page).getByTestId("add-hotspot-hotspots");
    await add.click();
    await add.click();
    // Two zones in the same place: the second one gets an "overlap" warning on its area.
    await page.evaluate(async () => { await (window as unknown as Win).__VN_EDITOR_STORE__.getState().validateNow(); });
    await panel(page).getByTestId("hotspot-hotspots[0]").locator(".hotspot-card-main").click();
    await expect(panel(page).getByTestId("hotspot-hotspots[0]")).toHaveClass(/selected/);
    await page.locator(".rail").getByRole("button", { name: /Problems|Проблемы/ }).click();
    const problem = page.getByTestId("problem-card").filter({ hasText: locale === "ru" ? /перекрываются/ : /overlap/ }).first();
    await problem.locator(".v2-problem-main").click();
    await problem.getByTestId("problem-action").click();
    await page.locator(".rail").getByRole("button", { name: /^(Scenes|Сцены)$/ }).click();
    await expect(panel(page).getByTestId("hotspot-hotspots[1]")).toHaveClass(/selected/);
    await expect(panel(page).getByTestId("hotspot-fields")).toHaveAttribute("data-zone", "hotspots[1]");
    await expect(panel(page).getByTestId("hotspot-points")).toHaveAttribute("open", "");
  });
}
