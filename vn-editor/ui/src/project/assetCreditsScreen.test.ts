import fs from "node:fs";
import { describe, expect, it } from "vitest";
import { font_licence_credit, initSync, visual_elements } from "../wasm/vn_core_wasm.js";
import { ASSET_CREDITS_PAGE_ID, assetCreditsEmpty, assetCreditsJson, assetCreditsPage, withAssetCreditsPage } from "./assetCreditsScreen";

initSync({ module: fs.readFileSync(new URL("../wasm/vn_core_wasm_bg.wasm", import.meta.url)) });

const project = (assets: Record<string, unknown>) =>
  JSON.stringify({
    meta: { format_version: 10, title: "T", start_scene: "s", variables: [], assets },
    characters: {},
    scenes: { s: { id: "s", title: "S", graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" } } },
  });
const on = JSON.stringify({ theme_version: 4, extras: { credits: { asset_credits: true } } });
const ruOn = JSON.stringify({
  theme_version: 4,
  extras: { credits: { asset_credits: true } },
  strings: { headings: { asset_credits: "Авторы материалов", other_licences: "Другие лицензии" } },
});

describe("asset authors page", () => {
  it("is the exporter's asset_credits.json, only when on and something is listed", () => {
    const credited = project({ "assets/images/bg_roof.png": { licence: "cc_by", author: "Jane Doe", source: "example.org/roof" } });
    const text = assetCreditsJson(credited, on, []);
    expect(JSON.parse(text)).toEqual({
      asset_credits_version: 1,
      groups: [{ licence: "cc_by", entries: [{ name: "bg roof", author: "Jane Doe", source: "example.org/roof" }] }],
    });
    expect(text.endsWith("}\n")).toBe(true);
    expect(assetCreditsJson(credited, JSON.stringify({ theme_version: 4 }), [])).toBe("null");
    expect(assetCreditsEmpty(credited, on, true, [])).toBe(false);

    const free = project({ "assets/images/a.png": { licence: "cc0", author: "Kim" }, "assets/images/b.png": { licence: "own" } });
    expect(assetCreditsJson(free, on, [])).toBe("null");
    expect(assetCreditsEmpty(free, on, true, [])).toBe(true);
    expect(assetCreditsEmpty(free, on, false, [])).toBe(false);
  });

  it("names the theme's own font by its licence file (#9efjegsa)", () => {
    const font = JSON.stringify({ ...JSON.parse(on), fonts: { dialogue: { path: "assets/fonts/Own.ttf", license: "assets/fonts/Own_LICENSE.txt" } } });
    const says = JSON.parse(font_licence_credit("Copyright (c) 2020 Anna Type\nSIL Open Font License"));
    const assets = [{ path: "assets/fonts/Own_LICENSE.txt", kind: "licence" as const, bytes: 1, says }];
    expect(JSON.parse(assetCreditsJson(project({}), font, assets)).groups).toEqual([
      { licence: "ofl", entries: [{ name: "Own", author: "Copyright (c) 2020 Anna Type" }] },
    ]);
  });

  it("draws with the theme's words and the licence names", () => {
    const text = assetCreditsJson(
      project({ "assets/images/logo.png": { licence: "other", author: "Kim", licence_text: "Ask first" } }),
      ruOn,
      [],
    );
    expect(assetCreditsPage(text, ruOn)).toEqual({
      id: "asset-credits",
      title: "Авторы материалов",
      sections: [{ heading: "Другие лицензии", body: "logo — Kim — Ask first" }],
    });
    expect(assetCreditsPage("null", ruOn)).toBeNull();
  });
});

describe("the registry's screens", () => {
  it("get the page after the artist's pages, as the player shows them", () => {
    const credited = project({ "assets/images/bg_roof.png": { licence: "cc_by", author: "Jane Doe" } });
    const theme = JSON.parse(on);
    const artist = { screens_version: 1, credits: [{ id: "main", title: "Credits", sections: [] }] } as never;
    const shown = withAssetCreditsPage(artist, credited, theme, []);
    expect(shown?.credits?.map((page) => page.id)).toEqual(["main", ASSET_CREDITS_PAGE_ID]);
    expect(withAssetCreditsPage(artist, credited, { theme_version: 4 } as never, [])).toBe(artist);
    const elements = JSON.parse(visual_elements(on, JSON.stringify(shown))) as { id: string; popover: string[]; screens_paths: string[] }[];
    const page = elements.find((element) => element.id === `extras.credits.${ASSET_CREDITS_PAGE_ID}`);
    expect(page).toMatchObject({ popover: ["strings.headings.asset_credits"], screens_paths: [] });
  });
});
