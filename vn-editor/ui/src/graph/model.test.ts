import { describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import type { Project } from "../gen/Project";
import { buildGraph } from "./model";

const project = {
  meta: { format_version: 2, title: "T", start_scene: "a", variables: [] },
  characters: {},
  scenes: {
    a: {
      id: "a",
      title: "A",
      graph_pos: { x: 10, y: 20 },
      steps: [],
      exit: { type: "choice", options: [
        { text: "Go b", target: "b" },
        { text: "", target: "missing" },
      ] },
    },
    b: {
      id: "b",
      title: "B",
      graph_pos: { x: 300, y: 0 },
      steps: [],
      exit: { type: "branch", cases: [{ condition: { all: [] }, target: "a" }], default: "b" },
    },
  },
} as unknown as Project;

const issues: Issue[] = [
  { severity: "error", kind: "dead_end", scene: "b", step: null, field: "exit", message: "dead", target: { kind: "story_scene", sceneId: "b" } },
  { severity: "warning", kind: "unreachable_scene", scene: "b", step: null, field: "id", message: "unreachable", target: { kind: "story_scene", sceneId: "b" } },
];

describe("buildGraph", () => {
  it("makes one node per scene with start and issue badges", () => {
    const { nodes } = buildGraph(project, issues);
    expect(nodes.map((node) => node.id)).toEqual(["a", "b"]);
    expect(nodes[0]).toMatchObject({ id: "a", position: { x: 10, y: 20 } });
    expect(nodes[0].data.start).toBe(true);
    expect(nodes[1].data).toMatchObject({ start: false, problems: 2, tone: "error" });
  });

  it("makes deterministic edges with choice labels", () => {
    const { edges } = buildGraph(project, issues);
    expect(edges).toEqual([
      { id: "a:choice:0", source: "a", target: "b", label: "Go b", kind: "choice", conditional: false },
      { id: "a:choice:1", source: "a", target: "missing", label: "Answer 2", kind: "choice", conditional: false },
      { id: "b:cases:0", source: "b", target: "a", label: "case 1", kind: "case", conditional: false },
      { id: "b:default", source: "b", target: "b", label: "Otherwise", kind: "default", conditional: false },
    ]);
  });

  it("uses variable display names in graph condition labels", () => {
    const namedProject = {
      ...project,
      meta: {
        ...project.meta,
        variables: [{ id: "trust", name: "Доверие", kind: "int", default: 0 }],
      },
      scenes: {
        ...project.scenes,
        a: {
          ...project.scenes.a,
          steps: [
            {
              type: "jump",
              id: "j",
              to: "b",
              when: { all: [{ variable: "trust", op: "ge", value: 2 }] },
            },
          ],
        },
      },
    } as unknown as Project;
    const edge = buildGraph(namedProject, []).edges.find((item) => item.id === "a:jump:j");
    expect(edge?.label).toBe("Доверие ≥ 2");
    expect(edge?.label).not.toContain("trust");
  });

  it("marks conditional choice/branch edges", () => {
    const conditionalProject = {
      meta: { ...project.meta, start_scene: "a" },
      characters: {},
      scenes: {
        a: {
          ...project.scenes.a,
          exit: { type: "choice", options: [
            {
              text: "cond",
              target: "b",
              condition: { all: [{ variable: "trust", op: "ge", value: 2 }] },
            },
            { text: "open", target: "b" },
          ] },
        },
      },
    } as unknown as Project;
    const { edges } = buildGraph(conditionalProject, []);
    expect(edges.map((edge) => edge.conditional)).toEqual([true, false]);
    expect(edges[0].label).toBe("cond · trust ≥ 2");
  });

  it("keeps edges to missing scenes and lists the missing targets", () => {
    const model = buildGraph(project, issues);
    expect(model.edges.some((edge) => edge.target === "missing")).toBe(true);
    expect(model.missingTargets).toEqual(["missing"]);
  });

  it("has no edges for an end exit", () => {
    const endProject = {
      meta: { ...project.meta, start_scene: "a" },
      characters: {},
      scenes: {
        a: { ...project.scenes.a, exit: { type: "end" } },
      },
    } as unknown as Project;
    expect(buildGraph(endProject, []).edges).toEqual([]);
  });

  it("draws conditional jump-step edges with a condition label", () => {
    const jumpProject = {
      meta: { ...project.meta, start_scene: "a" },
      characters: {},
      scenes: {
        a: {
          ...project.scenes.a,
          steps: [
            {
              type: "jump",
              id: "s1",
              to: "b",
              when: { all: [{ variable: "trust", op: "ge", value: 2 }] },
            },
          ],
          exit: { type: "end" },
        },
        b: { ...project.scenes.b, exit: { type: "end" } },
      },
    } as unknown as Project;
    const { edges } = buildGraph(jumpProject, []);
    expect(edges).toEqual([
      {
        id: "a:jump:s1",
        source: "a",
        target: "b",
        label: "trust ≥ 2",
        kind: "jump",
        conditional: true,
      },
    ]);
  });

  it("draws edges only for choice-step options that goto a scene", () => {
    const choiceProject = {
      meta: { ...project.meta, start_scene: "a" },
      characters: {},
      scenes: {
        a: {
          ...project.scenes.a,
          steps: [
            {
              type: "choice",
              id: "c1",
              options: [
                { label: "Stay", then: "continue" },
                {
                  label: "Leave",
                  then: { goto: "b" },
                  condition: { all: [{ variable: "trust", op: "ge", value: 2 }] },
                },
              ],
            },
          ],
          exit: { type: "end" },
        },
        b: { ...project.scenes.b, exit: { type: "end" } },
      },
    } as unknown as Project;
    const { edges } = buildGraph(choiceProject, []);
    expect(edges).toEqual([
      {
        id: "a:stepchoice:c1:1",
        source: "a",
        target: "b",
        label: "Leave · trust ≥ 2",
        kind: "choice",
        conditional: true,
      },
    ]);
  });
});
