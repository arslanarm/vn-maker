import { afterEach, describe, expect, it } from "vitest";
import type { AssetEntry, Theme } from "../api/types";
import type { Project } from "../gen/Project";
import { forgetThemeImages, gameLookImages, rememberThemeImages, shelfPictures } from "./themeImages";

const img = (path: string): AssetEntry => ({ path, kind: "image", bytes: 1 }) as AssetEntry;

const project = {
  meta: { format_version: 9, title: "T", game_id: "t", start_scene: "s", variables: [] },
  characters: { anna: { id: "anna", display_name: "Anna", expressions: { neutral: "assets/images/anna.png" } } },
  scenes: {
    s: {
      id: "s",
      title: "S",
      graph_pos: { x: 0, y: 0 },
      steps: [{ type: "background", id: "b", asset: "assets/images/shared.png" }],
      exit: { type: "end" },
    },
  },
} as unknown as Project;

const theme = {
  dialogue: { box: { image: "assets/images/frame.png" } },
  title: { background: "assets/images/shared.png" },
} as unknown as Theme;

const assets = ["anna", "frame", "shared", "loose", "theme_button"].map((name) => img(`assets/images/${name}.png`));
const slices = { project, theme, screens: null, assets };
const paths = (list: AssetEntry[]) => list.map((asset) => asset.path);

afterEach(() => forgetThemeImages());

describe("game look pictures (QA N2)", () => {
  it("are what the theme uses and no scene does, not what the name says", () => {
    expect([...gameLookImages(slices)]).toEqual(["assets/images/frame.png"]);
    // The shelf keeps the artist's pictures, the one also used in a moment,
    // and an unused file even if its name starts with "theme_".
    expect(paths(shelfPictures(slices))).toEqual([
      "assets/images/shared.png",
      "assets/images/loose.png",
      "assets/images/theme_button.png",
    ]);
  });

  it("stay off the shelf after a style replaced the theme that used them", () => {
    const before = { ...slices, theme: { dialogue: { box: { image: "assets/images/theme_button.png" } } } as unknown as Theme };
    rememberThemeImages("p", before);
    const after = { ...slices, theme: null };
    const earlier = rememberThemeImages("p", after);
    // frame.png was never a theme picture here, so it is the artist's.
    expect(paths(shelfPictures(after, earlier))).toEqual(["assets/images/frame.png", "assets/images/shared.png", "assets/images/loose.png"]);
    expect([...gameLookImages(after, earlier)]).toEqual(["assets/images/theme_button.png"]);
    // Another project starts afresh.
    expect([...rememberThemeImages("other", after)]).toEqual([]);
  });

  it("a game-look picture the artist puts into a moment comes back to the shelf", () => {
    const used = structuredClone(project);
    (used.scenes.s.steps as unknown[]).push({ type: "background", id: "c", asset: "assets/images/frame.png" });
    expect(gameLookImages({ ...slices, project: used }).size).toBe(0);
    expect(paths(shelfPictures({ ...slices, project: used }))).toContain("assets/images/frame.png");
  });
});
