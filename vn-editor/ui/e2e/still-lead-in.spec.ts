// Strip stills and the stage carry over the scene that leads in (#9xu2ziyg):
// in the demo, "Talking with Anna" sets no background and Rooftop leads into
// it, so its moments show Rooftop's background, as in play. Hallway sets its
// own and keeps it. A player without `still_lead_in` gets no `lead_in` and
// draws a clean stage, as before.
import { expect, test, type Page } from "@playwright/test";

type LogEntry = { name: string; scene?: string; step?: string; exit?: boolean; lead_in?: string[]; background?: string | null; unchanged: boolean };

const TEXT = {
  en: {
    open: "Open demo project",
    // "talk" shows Mira and Anna itself: only the background came over.
    note: "Shown: background as at the end of “Rooftop”.",
    many: "Shown: background and characters as at the end of “Rooftop” (first of 2 scenes).",
  },
  ru: {
    open: "Открыть демо-проект",
    note: "Показано: фон — как в конце «Rooftop».",
    many: "Показано: фон и персонажи — как в конце «Rooftop» (первая из 2 сцен).",
  },
} as const;

const log = (page: Page) =>
  page.evaluate(() => (window as unknown as { __vnStillLog?: LogEntry[] }).__vnStillLog ?? []) as Promise<LogEntry[]>;
/** The newest still asked for one of a scene's moment cards. */
const lastFor = async (page: Page, scene: string) =>
  (await log(page)).filter((entry) => entry.scene === scene && !entry.exit).at(-1);

const stageBg = (page: Page) =>
  page.frameLocator('iframe[data-testid="preview-frame"]').locator("#still-bg");

async function open(page: Page, locale: "en" | "ru", scene: RegExp) {
  await page.addInitScript((l) => localStorage.setItem("vn-editor-locale", l), locale);
  await page.goto("/");
  await page.getByRole("button", { name: TEXT[locale].open }).click();
  await page.locator(".scene-list").getByRole("button", { name: scene }).click();
  await expect(page.locator('[data-stage-mode="live"]')).toBeVisible({ timeout: 15_000 });
}

const setBackground = (page: Page, scene: string, asset: string) =>
  page.evaluate(
    ([sceneId, path]) => {
      const store = (window as unknown as { __VN_EDITOR_STORE__: { getState: () => any } }).__VN_EDITOR_STORE__.getState();
      store.mutateProject((project: any) => {
        const target = project.scenes[sceneId];
        const steps = target.steps.map((step: any) => (step.type === "background" ? { ...step, asset: path } : step));
        return { ...project, scenes: { ...project.scenes, [sceneId]: { ...target, steps } } };
      });
    },
    [scene, asset],
  );

for (const locale of ["en", "ru"] as const) {
  test(`a scene without its own background shows the lead-in's on its strip cards and stage, with the note (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    await open(page, locale, /Talking with Anna/);

    // The stage: Rooftop's background, and the note says where it comes from.
    await expect(stageBg(page)).toHaveAttribute("src", /bg_rooftop\.png$/);
    await expect(page.getByTestId("preview-assumed")).toHaveText(text.note);

    // The strip's cards ask with Rooftop leading in.
    await expect(page.locator('.v2-moment-card [data-still="1"]').first()).toBeVisible();
    await expect.poll(async () => (await lastFor(page, "talk"))?.lead_in).toEqual(["rooftop"]);
    expect((await lastFor(page, "talk"))?.background).toBe("assets/images/bg_rooftop.png");

    // A new background in Rooftop reaches the next scene's cards and stage.
    const before = await page.locator('[data-testid="moment-0"] img').getAttribute("src");
    await setBackground(page, "rooftop", "assets/images/bg_hallway.png");
    await expect(stageBg(page)).toHaveAttribute("src", /bg_hallway\.png$/);
    await expect.poll(async () => (await lastFor(page, "talk"))?.background).toBe("assets/images/bg_hallway.png");
    await expect.poll(() => page.locator('[data-testid="moment-0"] img').getAttribute("src")).not.toBe(before);
  });

  test(`a scene that sets its own background keeps its stills and gets no note when nothing is carried over (${locale})`, async ({ page }) => {
    const text = TEXT[locale];
    await open(page, locale, /Hallway/);
    // Hallway's first moment sets its own background and hides Anna and Mira.
    await expect(stageBg(page)).toHaveAttribute("src", /bg_hallway\.png$/);
    await expect.poll(async () => (await log(page)).some((entry) => entry.scene === "hallway" && entry.background === "assets/images/bg_hallway.png")).toBe(true);
    for (const entry of (await log(page)).filter((item) => item.scene === "hallway")) {
      expect(entry.background, entry.step).toBe("assets/images/bg_hallway.png");
    }
    // Rooftop and Talking with Anna both lead in, but Hallway's first moment
    // has its own background and hides Anna: nothing carried over, no note.
    await expect(page.getByTestId("preview-assumed")).toHaveCount(0);
    expect(text.many).toContain("2");
  });

  test(`an older player draws a clean stage and gets no lead_in (${locale})`, async ({ page }) => {
    await page.addInitScript(() => localStorage.setItem("vn-mock-no-lead-in", "1"));
    await open(page, locale, /Talking with Anna/);
    await expect(page.locator('.v2-moment-card [data-still="1"]').first()).toBeVisible();
    await expect.poll(async () => (await lastFor(page, "talk")) !== undefined).toBe(true);
    for (const entry of (await log(page)).filter((item) => item.scene === "talk")) {
      expect(entry.lead_in, entry.step).toBeUndefined();
    }
    await expect(stageBg(page)).not.toHaveAttribute("src", /bg_rooftop\.png$/);
    await expect(page.getByTestId("preview-assumed")).toHaveCount(0);
  });
}
