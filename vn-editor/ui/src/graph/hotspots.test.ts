import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import type { Scene } from "../gen/Scene";
import { buildGraph } from "./model";

function hotspot(id: string, target: string, tooltip = "") {
  return {
    id,
    area: { kind: "rect" as const, x: 0.1, y: 0.1, w: 0.2, h: 0.2 },
    target: null,
    tooltip: tooltip || null,
    cursor: "pointer" as const,
    hover_image: null,
    condition: null,
    effects: [],
    once: false,
    required: false,
    then: { goto: target },
  };
}

function scene(id: string, extra: Partial<Scene> = {}): Scene {
  return { id, title: id, graph_pos: { x: 0, y: 0 }, steps: [], exit: { type: "end" }, ...extra };
}

const project: Project = {
  meta: { format_version: 7, title: "T", game_id: "t", start_scene: "a", variables: [] },
  characters: {},
  scenes: {
    a: scene("a", {
      steps: [
        {
          type: "hotspots", id: "h1", complete: "manual",
          hotspots: [hotspot("door", "b", "Open door"), { ...hotspot("skip", "a"), then: "continue" as const }],
        } as any,
        {
          type: "hotspots", id: "h2", complete: "manual",
          views: [
            { id: "front", background: null, camera: null, nav: null, hotspots: [hotspot("bell", "c")] },
            { id: "back", background: null, camera: null, nav: null, hotspots: [hotspot("stay", "c")] },
          ],
        } as any,
      ],
    }),
    b: scene("b"),
    c: scene("c"),
  },
};

describe("hotspot goto graph edges", () => {
  it("adds one edge per hotspot with goto, flat and per-view, skipping continue", () => {
    const { edges } = buildGraph(project, []);
    const hotspots = edges.filter((edge) => edge.kind === "hotspot");
    expect(hotspots).toHaveLength(3);
    expect(hotspots.map((edge) => edge.target)).toEqual(["b", "c", "c"]);
    expect(hotspots[0]).toMatchObject({ id: "a:hotspot:h1:flat:door", label: "Open door", conditional: false });
    expect(hotspots[1].id).toBe("a:hotspot:h2:v0:bell");
    expect(hotspots[2].id).toBe("a:hotspot:h2:v1:stay");
  });
});
