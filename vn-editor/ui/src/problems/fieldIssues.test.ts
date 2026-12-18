import { describe, expect, it } from "vitest";
import type { Issue } from "../gen/Issue";
import { matchesIssueField, rowIssueForDisplay, rowIssueMessage, rowIssues, screensIssuesForField } from "./fieldIssues";
import { presentIssue } from "./present";

function issue(kind: string, field: string): Issue {
  return { kind, field, severity: "error", message: `${kind} at ${field}` } as unknown as Issue;
}

describe("inline field issues (P6 F2/F3)", () => {
  it("a list summary owns only its own issue, not its items' fields", () => {
    expect(matchesIssueField("help[0].rows", "help[0].rows", true)).toBe(true);
    expect(matchesIssueField("help[0].rows[1].action", "help[0].rows", true)).toBe(false);
    expect(matchesIssueField("help[0].rows[1].action", "help[0].rows")).toBe(true);
    expect(matchesIssueField("help[0].rows[1].action", "help[0].rows[1].action")).toBe(true);
    expect(matchesIssueField("help[0].rowsx", "help[0].rows")).toBe(false);
  });

  it("an empty help row action shows once in Screens content", () => {
    const issues = [issue("screens_invalid", "help[0].rows[1].action")];
    expect(screensIssuesForField(issues, "help[0].rows", true)).toHaveLength(0);
    expect(screensIssuesForField(issues, "help[0].rows[1].action")).toHaveLength(1);
    expect(screensIssuesForField(issues, "help[0].rows[1].keys")).toHaveLength(0);
  });

  it("settings rows take their file's issues at their paths or below", () => {
    const issues = [
      issue("theme_value", "screen.base_width"),
      issue("theme_value", "dialogue.box.padding.left"),
      issue("screens_invalid", "help[0].rows[1].action"),
      issue("missing_asset", "screen.base_width"),
    ];
    expect(rowIssues(issues, ["screen.base_width"], "theme").map((item) => item.field)).toEqual(["screen.base_width"]);
    expect(rowIssues(issues, ["dialogue.box.padding"], "theme").map((item) => item.field)).toEqual(["dialogue.box.padding.left"]);
    expect(rowIssues(issues, ["help[0].rows[1].action"], "screens")).toHaveLength(1);
    expect(rowIssues(issues, ["help[0].rows[1].action"], "theme")).toHaveLength(0);
    expect(rowIssues(issues, ["", "screen.base_height"], "theme")).toHaveLength(0);
  });
});

describe("row issue text in the control's units (designer must, #ksretkcr)", () => {
  const range = (value: string) =>
    ({
      kind: "theme_value",
      reason: "range",
      field: "dialogue.box.opacity",
      severity: "error",
      message: "dialogue.box.opacity must be between 0 and 1 (got 7).",
      params: { min: "0", max: "1", value, reason: "range" },
    }) as unknown as Issue;

  it("see-through flips 0–1 into 0–100 % and shows the value as on the control", () => {
    const shown = rowIssueForDisplay(range("7"), { show: "see_through", unit: "%" });
    expect(shown.params).toMatchObject({ min: "0", max: "100 %", value: "−600 %" });
    expect(rowIssueMessage(range("7"), { show: "see_through", unit: "%" }, "en", presentIssue)).toBe(
      "This value must be between 0 and 100 % (now −600 %). Choose a value in that range.",
    );
    expect(rowIssueMessage(range("7"), { show: "see_through", unit: "%" }, "ru", presentIssue)).toBe(
      "Значение должно быть от 0 до 100 % (сейчас −600 %). Выберите значение из этого диапазона.",
    );
  });

  it("percent, seconds and plain px keep their own scale; Problems text stays unchanged", () => {
    expect(rowIssueForDisplay(range("7"), { show: "percent", unit: "%" }).params).toMatchObject({ min: "0", max: "100 %", value: "700 %" });
    const ms = { ...range("90000"), params: { min: "0", max: "60000", value: "90000" } } as unknown as Issue;
    expect(rowIssueForDisplay(ms, { show: "seconds", unit: "s" }).params).toMatchObject({ min: "0", max: "60 s", value: "90 s" });
    const px = { ...range("9000"), params: { min: "640", max: "3840", value: "9000" } } as unknown as Issue;
    expect(rowIssueForDisplay(px, { unit: "px" }).params).toMatchObject({ min: "640", max: "3840 px", value: "9000 px" });
    expect(presentIssue(range("7"), "en").message).toContain("between 0 and 1 (now 7)");
    expect(presentIssue(rowIssueForDisplay(range("7"), { show: "see_through", unit: "%" }), "en").details.code).toBe("theme_value.range");
  });

  it("an empty Screens text says so briefly at its row", () => {
    const empty = { ...issue("screens_invalid", "help[0].rows[1].action"), reason: "empty_text" } as unknown as Issue;
    expect(rowIssueMessage(empty, null, "en", presentIssue)).toBe("This field is empty. Fill it in or remove the line.");
    expect(rowIssueMessage(empty, null, "ru", presentIssue)).toBe("Поле пустое. Заполните его или уберите строку.");
  });
});
