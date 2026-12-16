import { afterEach, describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { setCurrentLocale } from "../i18n";
import { issueText } from "./translate";

function issue(params: Record<string, string>, message = "core fallback message"): Issue {
  return {
    severity: "error",
    kind: "theme_value",
    reason: params.reason,
    scene: null,
    step: null,
    field: params.field ?? "theme",
    message,
    params,
    target: { kind: "theme_field", path: params.field ?? "theme" },
  };
}

afterEach(() => setCurrentLocale("en"));

describe("theme_value plain templates", () => {
  it("renders reason-specific English and Russian without the raw field path", () => {
    const value = issue({
      reason: "range",
      field: "screen.base_width",
      value: "100",
      min: "640",
      max: "3840",
    });
    setCurrentLocale("en");
    const en = issueText(value);
    expect(en).toContain("between 640 and 3840");
    expect(en).toContain("100");
    expect(en).not.toContain("screen.base_width");
    setCurrentLocale("ru");
    const ru = issueText(value);
    expect(ru).toContain("от 640 до 3840");
    expect(ru).toContain("100");
    expect(ru).not.toContain("screen.base_width");
  });

  it("never falls back to the raw core message when a param is missing or the reason is unknown", () => {
    for (const locale of ["en", "ru"] as const) {
      setCurrentLocale(locale);
      const missing = issue(
        { reason: "color", field: "dialogue.box.color", value: "red" },
        "core colour message",
      );
      expect(issueText(missing)).not.toBe("core colour message");
      const unknown = issue(
        { reason: "brand_new_reason", field: "x", value: "y" },
        "core unknown message",
      );
      expect(issueText(unknown)).not.toBe("core unknown message");
    }
  });
});
