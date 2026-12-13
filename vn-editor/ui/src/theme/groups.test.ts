import { describe, expect, it } from "vitest";
import fixture from "./default-theme.json";
import { THEME_GROUPS, flattenTheme, groupForPath } from "./groups";

describe("theme groups", () => {
  it("assigns every default-theme field to exactly one group", () => {
    const fields = flattenTheme(fixture).filter((path) => path !== "theme_version");
    const seen = new Map<string, string>();
    for (const path of fields) {
      const group = groupForPath(path);
      expect(group, `${path} has no group`).not.toBeNull();
      expect(seen.has(path), `${path} assigned twice`).toBe(false);
      seen.set(path, group!);
    }
    expect(fields.length).toBe(seen.size);
    const groups = new Set(seen.values());
    expect([...groups].sort()).toEqual(THEME_GROUPS.map((group) => group.id).sort());
  });
});
