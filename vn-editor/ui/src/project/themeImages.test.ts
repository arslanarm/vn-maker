import { afterEach, describe, expect, it } from "vitest";
import type { AssetEntry, Theme } from "../api/types";
import type { Project } from "../gen/Project";
import { forgetThemeImages, gameLookImages, picturesLeftByLook, rememberThemeImages, SCREEN_BACKGROUNDS, shelfPictures, stillUnused, type Slices } from "./themeImages";

const img = (path: string): AssetEntry => ({ path, kind: "image", bytes: 1 }) as AssetEntry;
const p = (name: string) => `assets/images/${name}.png`;

const scene = (background: string) => ({
  id: "s",
  title: "S",
  graph_pos: { x: 0, y: 0 },
  steps: [{ type: "background", id: "b", asset: p(background) }],
  exit: { type: "end" },
});

const project = (background: string) => ({
  meta: { format_version: 9, title: "T", game_id: "t", start_scene: "s", variables: [] },
  characters: { anna: { id: "anna", display_name: "Anna", expressions: { neutral: p("anna") } } },
  scenes: { s: scene(background) },
}) as unknown as Project;

// The demo's case: bg_rooftop is the title's background and moment 1's.
const theme = {
  dialogue: { box: { image: p("frame") } },
  title: { background: p("bg_rooftop") },
} as unknown as Theme;

const assets = ["anna", "frame", "bg_rooftop", "bg_hallway", "loose", "theme_button"].map((name) => img(p(name)));
const slices: Slices = { project: project("bg_rooftop"), theme, screens: null, assets };
const paths = (list: AssetEntry[]) => list.map((asset) => asset.path);

afterEach(() => forgetThemeImages());

describe("game look pictures (QA N2, @designer's four rules)", () => {
  it("only an interface detail → game look; no references at all → shelf, whatever the name", () => {
    expect([...gameLookImages(slices)]).toEqual([p("frame")]);
    expect(paths(shelfPictures(slices))).toEqual([p("bg_rooftop"), p("bg_hallway"), p("loose"), p("theme_button")]);
  });

  it("a style swapped the theme out: its frames stay game look for this session", () => {
    const before = { ...slices, theme: { dialogue: { box: { image: p("theme_button") } } } as unknown as Theme };
    rememberThemeImages("p", before);
    const after = { ...slices, theme: null };
    const earlier = rememberThemeImages("p", after);
    expect([...gameLookImages(after, earlier)]).toEqual([p("theme_button")]);
    // frame.png was never an interface detail in this session: the artist's.
    expect(paths(shelfPictures(after, earlier))).toEqual([p("frame"), p("bg_rooftop"), p("bg_hallway"), p("loose")]);
    // Another project starts afresh: only what it uses now.
    const fresh = rememberThemeImages("other", after);
    expect([...fresh.look]).toEqual([]);
    expect(gameLookImages(after, fresh).size).toBe(0);
  });

  it("a screen's background stays on the shelf after a moment stops using it, with and without this session's memory", () => {
    const earlier = rememberThemeImages("p", slices);
    const replaced = { ...slices, project: project("bg_hallway") };
    const later = rememberThemeImages("p", replaced);
    expect(paths(shelfPictures(replaced, later))).toContain(p("bg_rooftop"));
    expect(earlier.moments.has(p("bg_rooftop"))).toBe(true);
    // After reopening the project: no memory, the title still uses it.
    forgetThemeImages();
    expect(paths(shelfPictures(replaced))).toContain(p("bg_rooftop"));
    expect(gameLookImages(replaced).has(p("bg_rooftop"))).toBe(false);
  });

  it("an interface picture the artist puts into a moment comes back to the shelf, and stays there this session", () => {
    const used = project("frame");
    rememberThemeImages("p", { ...slices, project: used });
    expect(gameLookImages({ ...slices, project: used }).size).toBe(0);
    expect(paths(shelfPictures({ ...slices, project: used }))).toContain(p("frame"));
    // Swapped out of the moment again: a moment used it this session.
    const earlier = rememberThemeImages("p", slices);
    expect(gameLookImages(slices, earlier).has(p("frame"))).toBe(false);
  });

  it("every menu background counts as a screen background, by field", () => {
    for (const field of SCREEN_BACKGROUNDS.filter((path) => path.startsWith("menus."))) {
      const key = field.split(".").at(-1)!;
      const menus = { menus: { background_images: { [key]: p("frame") } } } as unknown as Theme;
      expect(gameLookImages({ ...slices, theme: menus }).has(p("frame"))).toBe(false);
    }
    // The same picture as a box frame is an interface detail.
    expect(gameLookImages(slices).has(p("frame"))).toBe(true);
  });
});

describe("pictures the old look left after a style (#w3djrmeg)", () => {
  // A style that draws the box with its own picture and keeps the title.
  const styled = { dialogue: { box: { image: p("theme_button") } }, title: { background: p("bg_rooftop") } } as unknown as Theme;

  it("counts what only the old theme used and nothing uses now", () => {
    expect(picturesLeftByLook(slices, styled)).toEqual([p("frame")]);
  });

  it("keeps out a picture a moment or the new look still uses, and files nothing used before", () => {
    // bg_rooftop: the title's and moment 1's; dropping it from the theme still leaves the moment.
    const noTitle = { dialogue: { box: { image: p("frame") } } } as unknown as Theme;
    expect(picturesLeftByLook(slices, noTitle)).toEqual([]);
    // loose was never used: not the style's doing.
    expect(picturesLeftByLook(slices, styled)).not.toContain(p("loose"));
  });

  it("leaves nothing when the same look is applied again or when there is no theme before", () => {
    expect(picturesLeftByLook(slices, theme)).toEqual([]);
    expect(picturesLeftByLook({ ...slices, theme: null }, styled)).toEqual([]);
  });

  it("counts again from the project now: Undo or deleting the files brings it to 0", () => {
    const left = picturesLeftByLook(slices, styled);
    expect(stillUnused({ ...slices, theme: styled }, left)).toEqual([p("frame")]);
    // Undo: the old theme uses it again.
    expect(stillUnused(slices, left)).toEqual([]);
    // Deleted in the Library.
    expect(stillUnused({ ...slices, theme: styled, assets: assets.filter((asset) => asset.path !== p("frame")) }, left)).toEqual([]);
  });
});
