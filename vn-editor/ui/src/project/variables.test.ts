import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import { countVariableReferences, renameVariableInProject, withRenamedVariable } from "./variables";

const project = {
  meta: {
    format_version: 4,
    title: "T",
    start_scene: "a",
    variables: [{ id: "trust", kind: "int", default: 0 }],
  },
  characters: {},
  scenes: {
    a: {
      id: "a",
      title: "A",
      graph_pos: { x: 0, y: 0 },
      steps: [
        { type: "set", id: "s", variable: "trust", value: 1 },
        {
          type: "jump",
          id: "j",
          to: "b",
          when: { all: [{ variable: "trust", op: "ge", value: 2 }] },
        },
        {
          type: "choice",
          id: "c",
          options: [
            {
              label: "More",
              condition: { all: [{ variable: "trust", op: "gt", value: 1 }] },
              effects: [{ type: "set", variable: "trust", value: 3 }],
              then: "continue",
            },
          ],
        },
      ],
      exit: {
        type: "choice",
        options: [
          {
            text: "Go",
            target: "b",
            condition: { all: [{ variable: "trust", op: "eq", value: 3 }] },
            effects: [{ type: "set", variable: "trust", value: 0 }],
          },
        ],
      },
    },
    b: {
      id: "b",
      title: "B",
      graph_pos: { x: 1, y: 0 },
      steps: [],
      exit: { type: "branch", cases: [{ condition: { all: [{ variable: "trust", op: "lt", value: 9 }] }, target: "a" }], default: "a" },
    },
  },
} as unknown as Project;

describe("variable references", () => {
  it("counts and renames every step/exit reference", () => {
    expect(countVariableReferences(project, "trust")).toBe(7);
    const renamed = renameVariableInProject(project, "trust", "courage");
    expect(renamed.count).toBe(7);
    const withMeta = withRenamedVariable(project, "trust", "courage");
    expect(JSON.stringify(withMeta)).not.toContain('"trust"');
    expect(withMeta.meta.variables[0].id).toBe("courage");
    expect(countVariableReferences(withMeta, "trust")).toBe(0);
  });
});
