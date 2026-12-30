// @vitest-environment jsdom
import { afterEach, describe, expect, it } from "vitest";
import { historyTarget, historyTargetOf, watchFieldTyping } from "./fieldTyping";

describe("whose Undo Ctrl+Z is", () => {
  it("is the project's until something is typed, and always outside a field", () => {
    for (const own of [false, true]) {
      for (const typed of [false, true]) {
        expect(historyTarget({ editable: false, typed, own })).toBe("project");
        expect(historyTarget({ editable: true, typed, own })).toBe(own || typed ? "field" : "project");
      }
    }
  });
});

describe("typing in a field", () => {
  let stop = () => {};
  afterEach(() => {
    stop();
    document.body.replaceChildren();
  });
  const input = (name: string) => {
    const field = document.createElement("input");
    field.name = name;
    document.body.append(field);
    return field;
  };
  const type = (field: HTMLElement) => field.dispatchEvent(new Event("input", { bubbles: true }));

  it("counts from the moment the field takes the focus", () => {
    stop = watchFieldTyping();
    const a = input("a");
    const b = input("b");
    a.focus();
    expect(historyTargetOf(a)).toBe("project");
    type(a);
    expect(historyTargetOf(a)).toBe("field");
    b.focus();
    expect(historyTargetOf(b)).toBe("project");
    a.focus();
    expect(historyTargetOf(a)).toBe("project");
  });

  it("leaves alone a field that undoes the project itself", () => {
    stop = watchFieldTyping();
    const own = input("own");
    own.dataset.history = "project";
    own.focus();
    expect(historyTargetOf(own)).toBe("field");
    expect(historyTargetOf(document.body)).toBe("project");
  });
});
