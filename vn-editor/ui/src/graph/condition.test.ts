import { describe, expect, it } from "vitest";
import type { Condition } from "../gen/Condition";
import { setCurrentLocale } from "../i18n";
import {
  caseLabel,
  choiceLabel,
  formatComparison,
  formatCondition,
  formatValue,
  truncateLabel,
} from "./condition";

const trust: Condition = {
  all: [
    { variable: "trust", op: "ge", value: 2 },
    { variable: "has_key", op: "eq", value: true },
  ],
};

describe("condition formatting", () => {
  it("uses readable operator symbols", () => {
    expect(formatComparison({ variable: "trust", op: "ge", value: 2 })).toBe(
      "trust ≥ 2",
    );
    expect(formatComparison({ variable: "trust", op: "ne", value: 2 })).toBe(
      "trust ≠ 2",
    );
    expect(formatComparison({ variable: "has_key", op: "eq", value: true })).toBe(
      "has_key = yes",
    );
    expect(formatComparison({ variable: "has_key", op: "ne", value: true })).toBe(
      "has_key = no",
    );
    expect(formatComparison({ variable: "name", op: "lt", value: "b" })).toBe(
      'name < "b"',
    );
  });

  it("joins every comparison and treats an empty list as always true", () => {
    expect(formatCondition(trust)).toBe("trust ≥ 2 and has_key = yes");
    expect(formatCondition({ all: [] })).toBe("");
    expect(formatCondition(null)).toBe("");
    expect(formatCondition(undefined)).toBe("");
  });

  it("formats values without losing the type", () => {
    expect(formatValue(true)).toBe("yes");
    expect(formatValue(false)).toBe("no");
    expect(formatValue(0)).toBe("0");
    expect(formatValue("Привет")).toBe('"Привет"');
  });

  it("uses Russian yes/no for boolean values", () => {
    setCurrentLocale("ru");
    try {
      expect(formatValue(true)).toBe("да");
      expect(formatValue(false)).toBe("нет");
      expect(formatComparison({ variable: "has_key", op: "eq", value: true })).toBe(
        "has_key = да",
      );
    } finally {
      setCurrentLocale("en");
    }
  });

  it("formats conditions with readable variable names and falls back to ids", () => {
    const project = {
      meta: {
        variables: [
          { id: "trust", name: "Trust", kind: "int" as const, default: 0 },
          { id: "has_key", name: "   ", kind: "bool" as const, default: false },
        ],
      },
    };
    expect(formatComparison({ variable: "trust", op: "ge", value: 2 }, project)).toBe(
      "Trust ≥ 2",
    );
    expect(formatCondition(trust, project)).toBe("Trust ≥ 2 and has_key = yes");
    expect(choiceLabel("Say hello", trust, project)).toBe(
      "Say hello · Trust ≥ 2 and has_key = yes",
    );
    expect(caseLabel(0, trust, project)).toBe("case 1: Trust ≥ 2 and has_key = yes");
  });

  it("labels choice and branch-case edges", () => {
    expect(choiceLabel("Say hello", trust)).toBe(
      "Say hello · trust ≥ 2 and has_key = yes",
    );
    expect(choiceLabel("Say hello", null)).toBe("Say hello");
    expect(choiceLabel("", null)).toBe("Choice");
    expect(caseLabel(0, trust)).toBe("case 1: trust ≥ 2 and has_key = yes");
    expect(caseLabel(1, { all: [] })).toBe("case 2");
  });

  it("truncates long labels for the canvas, keeping the full text elsewhere", () => {
    const long = "a".repeat(60);
    expect(truncateLabel(long, 20)).toHaveLength(20);
    expect(truncateLabel(long, 20).endsWith("…")).toBe(true);
    expect(truncateLabel("short", 20)).toBe("short");
  });
});
