import { expect, test, type Page } from "./test";

/** Everything on the moment strip, measured against the strip's inner edges. */
async function stripLayout(page: Page) {
  return page.evaluate(() => {
    const box = (element: Element) => element.getBoundingClientRect();
    const strip = document.querySelector(".v2-strip")!;
    const border = parseFloat(getComputedStyle(strip).borderBottomWidth);
    const parts = [...document.querySelectorAll(".v2-moment-card, .v2-new-moment, .v2-music-lane, .v2-next")]
      .filter((element) => box(element).height > 0)
      .map((element) => ({ name: element.className, bottom: box(element).bottom }));
    const scroll = box(document.querySelector(".v2-moments-scroll")!), wide = innerWidth > 1360;
    const stage = box(document.querySelector(".v2-stage")!);
    return {
      inner: box(strip).bottom - border,
      parts,
      // Free height under the cards and the music, where the scrollbar stands.
      bar: scroll.bottom - Math.max(...parts.filter((part) => !part.name.includes("v2-next")).map((part) => part.bottom)),
      overNext: wide ? Math.max(0, scroll.bottom - box(document.querySelector(".v2-strip .v2-next")!).top) : 0,
      music: parts.some((part) => part.name.includes("v2-music-lane")),
      stage: [Math.round(stage.width), Math.round(stage.height)],
    };
  });
}

/** The stage's size, fixed per window (#9efjegsa: room for the scrollbar). */
const stageBefore: Record<string, number[]> = { "1280x720": [956, 538], "1440x900": [1054, 593] };

for (const [width, height] of [[1280, 720], [1440, 900], [1920, 1080], [2560, 1440]] as const) {
  for (const locale of ["en", "ru"] as const) {
    test(`moment strip holds its cards, music lane and next scenes at ${width}x${height} (${locale})`, async ({ page }) => {
      const at = `${width}x${height}`;
      await page.setViewportSize({ width, height });
      await page.addInitScript((value) => localStorage.setItem("vn-editor-locale", value), locale);
      await page.goto("/");
      await page.getByRole("button", { name: locale === "ru" ? "Открыть демо-проект" : "Open demo project" }).click();
      await expect(page.locator('.v2-moment-card [data-still="1"]').first()).toBeVisible();

      const layout = await stripLayout(page);
      expect(layout.parts.length, at).toBeGreaterThan(3);
      for (const part of layout.parts) expect(part.bottom, `${at} ${part.name}`).toBeLessThanOrEqual(layout.inner + 0.5);
      // The compact strip has no music lane; the others show it.
      expect(layout.music, at).toBe(width > 1360);
      // The scrollbar covers no label: neither above it nor of the ways out.
      expect(layout.bar, at).toBeGreaterThanOrEqual(8);
      expect(layout.overNext, at).toBe(0);
      if (stageBefore[at]) expect(layout.stage, at).toEqual(stageBefore[at]);

      // The stage keeps its place for another moment and another scene.
      await page.getByTestId("moment-1").click();
      expect((await stripLayout(page)).stage, at).toEqual(layout.stage);
      await page.locator('[data-testid^="moment-next-"]').first().click();
      await expect(page.locator('.v2-moment-card [data-still="1"]').first()).toBeVisible();
      const next = await stripLayout(page);
      expect(next.stage, at).toEqual(layout.stage);
      for (const part of next.parts) expect(part.bottom, `${at} next scene ${part.name}`).toBeLessThanOrEqual(next.inner + 0.5);
    });
  }
}
