import { afterEach, describe, expect, it } from "vitest";
import { setCurrentLocale } from "../i18n";
import { themeForEditing } from "./defaults";
import { flattenTheme, groupForPath } from "./groups";
import { themePathLabel } from "./labels";

// Labels that are intentionally identical in English and Russian (symbols,
// short axis names, unavoidable technical terms).
const ALLOWED_SAME = new Set(["x", "y"]);

afterEach(() => setCurrentLocale("en"));

describe("Design theme field labels", () => {
  it("translates every theme path shown in Design into Russian", () => {
    const paths = flattenTheme(themeForEditing(null)).filter((path) => groupForPath(path) !== null);
    expect(paths.length).toBeGreaterThan(100);
    const untranslated: string[] = [];
    for (const path of paths) {
      const key = path.split(".").pop() ?? path;
      if (ALLOWED_SAME.has(key)) continue;
      setCurrentLocale("en");
      const english = themePathLabel(path);
      setCurrentLocale("ru");
      const russian = themePathLabel(path);
      if (russian === english) untranslated.push(`${path} (${english})`);
    }
    expect(untranslated).toEqual([]);
  });
});
