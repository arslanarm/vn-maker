import { describe, expect, it } from "vitest";
import type { Project } from "../gen/Project";
import {
  variableLabel,
  countVariableReferences,
  isValidGameId,
  isValidVariableId,
  normalizeDefault,
  renameVariableInProject,
  variableIdFromName,
  withRenamedVariable,
} from "./variables";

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

describe("variableLabel", () => {
  it("uses the trimmed display name and falls back to the id", () => {
    const project = {
      meta: {
        variables: [
          { id: "met_anna", name: "  Познакомились с Анной  ", kind: "bool" as const, default: false },
          { id: "trust", name: "   ", kind: "int" as const, default: 0 },
          { id: "plain", kind: "text" as const, default: "" },
        ],
      },
    };
    expect(variableLabel(project, "met_anna")).toBe("Познакомились с Анной");
    expect(variableLabel(project, "trust")).toBe("trust");
    expect(variableLabel(project, "plain")).toBe("plain");
    expect(variableLabel(project, "missing")).toBe("missing");
  });
});

describe("variableIdFromName", () => {
  const taken = (...ids: string[]) => ids.map((id) => ({ id, kind: "bool" as const, default: false }));

  it("transliterates Cyrillic and turns spaces and punctuation into underscores", () => {
    expect(variableIdFromName("Нашла ключ", [])).toBe("nashla_klyuch");
    expect(variableIdFromName("  Met   Anna!  ", [])).toBe("met_anna");
  });

  it("numbers duplicates instead of reusing an id", () => {
    expect(variableIdFromName("Нашла ключ", taken("nashla_klyuch"))).toBe("nashla_klyuch_2");
    expect(variableIdFromName("Нашла ключ", taken("nashla_klyuch", "nashla_klyuch_2"))).toBe("nashla_klyuch_3");
  });

  it("never starts with a digit, also when the prefixed id is taken", () => {
    expect(variableIdFromName("2 ключа", [])).toBe("variable_2_klyucha");
    expect(variableIdFromName("2 ключа", taken("variable_2_klyucha"))).toBe("variable_2_klyucha_2");
  });

  it("gives a valid id for any name, also in letters it cannot transliterate", () => {
    expect(variableIdFromName("鍵を見つけた", [])).toBe("variable");
    expect(variableIdFromName("🔑", taken("variable"))).toBe("variable_2");
    for (const name of ["Café", "Ключ №1", "_", "7", "Ünïcode ßtraße"]) {
      expect(isValidVariableId(variableIdFromName(name, []))).toBe(true);
    }
  });
});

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

  it("validates save ids and normalizes integer defaults", () => {
    expect(isValidGameId("my_game_1")).toBe(true);
    expect(isValidGameId("My Game")).toBe(false);
    expect(isValidGameId("con")).toBe(false);
    expect(isValidGameId("lpt9")).toBe(false);
    expect(isValidGameId("")).toBe(false);
    expect(normalizeDefault("int", 2.7)).toBe(2);
    expect(normalizeDefault("int", "3.9")).toBe(3);
    expect(normalizeDefault("int", Number.NaN)).toBe(0);
  });
});
