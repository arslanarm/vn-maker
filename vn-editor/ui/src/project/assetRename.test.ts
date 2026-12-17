import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import type { Theme } from "../api/types";
import { assetReferences, rewriteAssetReferences } from "./references";

const from = "assets/images/anna_neutral.png";
const to = "assets/images/anna_calm.png";

const project = {
  meta: { format_version: 9, title: "T", game_id: "t", start_scene: "s", variables: [] },
  characters: {
    anna: {
      id: "anna",
      display_name: "Anna",
      expressions: { neutral: from, smile: "assets/images/anna_smile.png" },
      talk: { neutral: "assets/images/anna_talk.anim.json" },
    },
  },
  scenes: {
    s: {
      id: "s",
      title: "S",
      graph_pos: { x: 0, y: 0 },
      steps: [
        { type: "background", id: "bg", asset: from },
        { type: "show", id: "show", character: "anna", expression: "neutral", position: "center" },
        { type: "insert_show", id: "ins", insert: "pic", asset: from, position: { x: 0.5, y: 0.5 }, width: 0.2, style: "default", z: 0 },
        { type: "music", id: "mus", asset: from, loop: true },
        { type: "sound", id: "sfx", asset: from },
        {
          type: "hotspots",
          id: "hs",
          complete: "manual",
          hotspots: [
            {
              id: "h",
              shape: { type: "rect", x: 0, y: 0, w: 0.2, h: 0.2 },
              then: {
                examine: {
                  steps: [
                    { type: "background", id: "nested_bg", asset: from },
                    { type: "sound", id: "nested_sfx", asset: from },
                  ],
                },
              },
            },
          ],
        },
      ],
      exit: { type: "end" },
    },
  },
} as unknown as Project;

const theme = {
  title: { background: from, logo: "assets/images/logo.png" },
  dialogue: { box: { image: from } },
  save_slots: { card: { image: from } },
} as unknown as Theme;

const screens = {
  screens_version: 1,
  splash: [{ id: "splash", text: "Hi", image: from }],
  achievements: [{ id: "a", title: "A", description: "D", icon: from }],
  jukebox: { tracks: [{ id: "t", title: "T", asset: from, cover: from }] },
  help: [{ id: "h", title: "H", rows: [{ action: "open", keys: "K", image: from }] }],
  credits: [{ id: "c", title: "C", sections: [{ heading: "H", body: "B", image: from }] }],
} as unknown as Screens;

describe("rewriteAssetReferences", () => {
  it("rewrites every reference kind in characters, scenes, theme and screens", () => {
    const beforeRefs = assetReferences(project, theme, screens, from);
    expect(beforeRefs.length).toBeGreaterThanOrEqual(15);
    const result = rewriteAssetReferences(project, theme, screens, from, to);
    expect(result.replaced).toBeGreaterThanOrEqual(15);
    // Every previous reference is gone; the new path is used everywhere.
    expect(JSON.stringify(result.project)).not.toContain(from);
    expect(JSON.stringify(result.theme)).not.toContain(from);
    expect(JSON.stringify(result.screens)).not.toContain(from);
    expect(assetReferences(result.project, result.theme, result.screens, from)).toEqual([]);
    expect(assetReferences(result.project, result.theme, result.screens, to).length).toBe(
      beforeRefs.length,
    );
    const anna = result.project.characters.anna;
    expect(anna.expressions.neutral).toBe(to);
    expect(anna.expressions.smile).toBe("assets/images/anna_smile.png");
    expect(anna.talk?.neutral).toBe("assets/images/anna_talk.anim.json");
    const steps = result.project.scenes.s.steps as unknown as Array<Record<string, unknown>>;
    expect(steps[0].asset).toBe(to); // background
    expect(steps[2].asset).toBe(to); // insert_show
    expect(steps[3].asset).toBe(to); // music
    expect(steps[4].asset).toBe(to); // sound
    const nested = (steps[5].hotspots as Array<{ then: { examine: { steps: Array<{ asset: string }> } } }>)[0]
      .then.examine.steps;
    expect(nested.map((step) => step.asset)).toEqual([to, to]);
    // Theme and screens nested values.
    expect(JSON.stringify(result.theme)).toContain("assets/images/logo.png");
    expect(JSON.stringify(result.theme)).not.toContain(from);
    expect(JSON.stringify(result.screens)).toContain(to);
    // Pure: original slices unchanged.
    expect(JSON.stringify(project)).toContain(from);
    expect(JSON.stringify(theme)).toContain(from);
    expect(JSON.stringify(screens)).toContain(from);
  });

  it("does not touch lookalike paths and is a no-op for the same path", () => {
    const same = rewriteAssetReferences(project, theme, screens, from, from);
    expect(same.replaced).toBe(0);
    expect(same.project).toBe(project);
    const result = rewriteAssetReferences(project, theme, screens, from, `${from}.bak`);
    expect(assetReferences(result.project, result.theme, result.screens, from)).toEqual([]);
    expect(result.project.characters.anna.expressions.neutral).toBe(`${from}.bak`);
    expect(assetReferences(result.project, result.theme, result.screens, `${from}.bak`).length).toBeGreaterThan(0);
  });
});
