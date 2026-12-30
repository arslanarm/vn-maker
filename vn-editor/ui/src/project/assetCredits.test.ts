import { describe, expect, it } from "vitest";
import type { AssetEntry, Theme } from "../api/types";
import type { Project } from "../gen/Project";
import {
  assetsWithoutLicence,
  creditBadge,
  creditFields,
  creditableAssets,
  licencesFor,
  markOwnWork,
  needsAuthor,
  setAssetCredit,
  themeFontLicence,
  themeFontLicenceField,
  trimAssetCredit,
} from "./assetCredits";
import { moveAssetCredit, removeAssetCredit, rewriteAssetReferences } from "./references";

const base = {
  meta: { format_version: 10, title: "T", game_id: "t", start_scene: "s", variables: [] },
  characters: {},
  scenes: {},
} as unknown as Project;

const withCredits = (assets: NonNullable<Project["meta"]["assets"]>): Project =>
  ({ ...base, meta: { ...base.meta, assets } }) as Project;

const theme = {
  fonts: {
    dialogue: { path: "assets/fonts/Body.ttf", license: "assets/fonts/OFL.txt", bold: { path: "assets/fonts/Body-Bold.ttf", license: "assets/fonts/OFL.txt" } },
    player_choices: [{ path: "assets/fonts/Hand.ttf", license: "assets/fonts/Hand-OFL.txt" }],
  },
} as unknown as Theme;

const entry = (path: string, extra: Partial<AssetEntry> = {}): AssetEntry => ({ path, kind: "image", bytes: 1, ...extra }) as AssetEntry;

describe("asset credits", () => {
  it("offers OFL only for fonts and asks for the author only for CC BY / CC BY-SA", () => {
    expect(licencesFor("assets/images/a.png")).toEqual(["cc0", "cc_by", "cc_by_sa", "own", "other"]);
    expect(licencesFor("assets/fonts/a.ttf")).toContain("ofl");
    expect(["cc0", "cc_by", "cc_by_sa", "ofl", "own", "other"].filter((l) => needsAuthor(l as never))).toEqual(["cc_by", "cc_by_sa"]);
  });

  it("shows fields as needed", () => {
    expect(creditFields(null)).toEqual({ author: false, source: false, licenceText: false });
    expect(creditFields("own")).toEqual({ author: false, source: false, licenceText: false });
    expect(creditFields("cc_by")).toEqual({ author: true, source: true, licenceText: false });
    expect(creditFields("other")).toEqual({ author: true, source: true, licenceText: true });
  });

  it("writes only data: empty values, entries and the map are dropped", () => {
    const one = setAssetCredit(base, "assets/images/a.png", { licence: "cc_by", author: "Jane" });
    expect(one.meta.assets).toEqual({ "assets/images/a.png": { licence: "cc_by", author: "Jane" } });
    const cleared = setAssetCredit(one, "assets/images/a.png", { author: "" });
    expect(cleared.meta.assets).toEqual({ "assets/images/a.png": { licence: "cc_by" } });
    const gone = setAssetCredit(cleared, "assets/images/a.png", { licence: null });
    expect("assets" in gone.meta).toBe(false);
    expect(base.meta).not.toHaveProperty("assets");
  });

  it("finds the theme's licence for a font, its field, and keeps those fonts out of the count", () => {
    expect(themeFontLicence(theme, "assets/fonts/Body-Bold.ttf")).toBe("assets/fonts/OFL.txt");
    expect(themeFontLicenceField(theme, "assets/fonts/Body.ttf")).toBe("fonts.dialogue.license");
    expect(themeFontLicenceField(theme, "assets/fonts/Body-Bold.ttf")).toBe("fonts.dialogue.bold.license");
    expect(themeFontLicenceField(theme, "assets/fonts/Hand.ttf")).toBe("fonts.player_choices");
    expect(themeFontLicence(theme, "assets/fonts/Other.ttf")).toBeNull();
    const assets = [
      entry("assets/images/a.png"),
      entry("assets/images/frame_1.png", { animation_source: true }),
      entry("assets/licenses/a.txt", { kind: "licence" } as Partial<AssetEntry>),
      entry("assets/fonts/Body.ttf", { kind: "font" } as Partial<AssetEntry>),
      entry("assets/fonts/Other.ttf", { kind: "font" } as Partial<AssetEntry>),
    ];
    expect(creditableAssets(assets, theme).map((a) => a.path)).toEqual(["assets/images/a.png", "assets/fonts/Other.ttf"]);
    expect(creditBadge(base, assets[3], theme, assets)).toEqual({ kind: "licence", licence: "theme_ofl" });
    expect(creditBadge(base, assets[0], theme, assets)).toEqual({ kind: "missing" });
    expect(creditBadge(base, assets[1], theme, assets)).toBeNull();
  });

  it("'all my work' marks only files without a licence", () => {
    const project = withCredits({ "assets/images/a.png": { licence: "cc0" }, "assets/images/b.png": { author: "Kim" } });
    const assets = ["a", "b", "c"].map((n) => entry(`assets/images/${n}.png`));
    const missing = assetsWithoutLicence(project, assets, null).map((a) => a.path);
    expect(missing).toEqual(["assets/images/b.png", "assets/images/c.png"]);
    const marked = markOwnWork(project, assets.map((a) => a.path));
    expect(marked.meta.assets).toEqual({
      "assets/images/a.png": { licence: "cc0" },
      "assets/images/b.png": { author: "Kim", licence: "own" },
      "assets/images/c.png": { licence: "own" },
    });
    expect(creditBadge(marked, assets[0], null, assets)).toEqual({ kind: "licence", licence: "cc0" });
  });

  it("moves the entry on rename and removes it on delete", () => {
    const project = withCredits({ "assets/images/a.png": { licence: "cc_by", author: "Jane" }, "assets/images/z.png": { licence: "own" } });
    const moved = moveAssetCredit(project, "assets/images/a.png", "assets/images/b.png");
    expect(moved.meta.assets).toEqual({ "assets/images/b.png": { licence: "cc_by", author: "Jane" }, "assets/images/z.png": { licence: "own" } });
    expect(moveAssetCredit(project, "assets/images/q.png", "assets/images/b.png")).toBe(project);
    const renamed = rewriteAssetReferences(project, null, null, "assets/images/a.png", "assets/images/A.png").project;
    expect(Object.keys(renamed.meta.assets ?? {})).toEqual(["assets/images/A.png", "assets/images/z.png"]);
    const removed = removeAssetCredit(removeAssetCredit(project, "assets/images/a.png"), "assets/images/z.png");
    expect("assets" in removed.meta).toBe(false);
    expect(removeAssetCredit(base, "assets/images/a.png")).toBe(base);
  });

  it("trims the edges of author, source and terms; spaces alone are empty", () => {
    const project = withCredits({ "assets/images/a.png": { licence: "other", author: "  Jane Doe ", source: "   ", licence_text: "Free\n" } });
    const trimmed = trimAssetCredit(project, "assets/images/a.png");
    expect(trimmed.meta.assets).toEqual({ "assets/images/a.png": { licence: "other", author: "Jane Doe", licence_text: "Free" } });
    expect(trimAssetCredit(trimmed, "assets/images/a.png")).toBe(trimmed);
    expect(trimAssetCredit(base, "assets/images/a.png")).toBe(base);
  });
});
