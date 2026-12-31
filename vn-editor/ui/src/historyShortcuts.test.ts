// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { historyShortcutAction, isEditableTarget, selectsWholeEditor } from "./historyShortcuts";

function key(key: string, mods: Partial<KeyboardEvent> = {}): KeyboardEvent {
  return { key, ctrlKey: false, metaKey: false, shiftKey: false, altKey: false, ...mods } as KeyboardEvent;
}

describe("historyShortcutAction", () => {
  it("maps Ctrl/Cmd+Z to undo and Ctrl/Cmd+Shift+Z / Ctrl+Y to redo", () => {
    expect(historyShortcutAction(key("z", { ctrlKey: true }))).toBe("undo");
    expect(historyShortcutAction(key("Z", { metaKey: true }))).toBe("undo");
    expect(historyShortcutAction(key("z", { ctrlKey: true, shiftKey: true }))).toBe("redo");
    expect(historyShortcutAction(key("z", { metaKey: true, shiftKey: true }))).toBe("redo");
    expect(historyShortcutAction(key("y", { ctrlKey: true }))).toBe("redo");
    expect(historyShortcutAction(key("y", { metaKey: true }))).toBe("redo");
    expect(historyShortcutAction(key("я", { code: "KeyZ", ctrlKey: true }))).toBe("undo");
    expect(historyShortcutAction(key("я", { code: "KeyZ", metaKey: true, shiftKey: true }))).toBe("redo");
    expect(historyShortcutAction(key("н", { code: "KeyY", ctrlKey: true }))).toBe("redo");
    expect(historyShortcutAction({ ...key("z", { ctrlKey: true }), isComposing: true })).toBeNull();
  });

  it("ignores unmodified, alt-modified and unrelated keys", () => {
    expect(historyShortcutAction(key("z"))).toBeNull();
    expect(historyShortcutAction(key("y", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(historyShortcutAction(key("z", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(historyShortcutAction(key("s", { ctrlKey: true }))).toBeNull();
  });
});

describe("isEditableTarget", () => {
  it("recognizes text-entry inputs, textareas and contenteditable", () => {
    expect(isEditableTarget(document.createElement("input"))).toBe(true);
    expect(isEditableTarget(document.createElement("textarea"))).toBe(true);
    for (const type of ["text", "search", "email", "url", "tel", "password", "number"]) {
      const input = document.createElement("input");
      input.type = type;
      expect(isEditableTarget(input)).toBe(true);
    }
    const editable = document.createElement("div");
    editable.setAttribute("contenteditable", "true");
    const child = document.createElement("span");
    editable.append(child);
    expect(isEditableTarget(editable)).toBe(true);
    expect(isEditableTarget(child)).toBe(true);
    expect(isEditableTarget(document.createElement("button"))).toBe(false);
    expect(isEditableTarget(document.body)).toBe(false);
    expect(isEditableTarget(null)).toBe(false);
  });

  it("leaves global undo active for non-text controls (select, colour, checkbox, range, file)", () => {
    for (const type of ["color", "checkbox", "radio", "range", "file"]) {
      const input = document.createElement("input");
      input.type = type;
      expect(isEditableTarget(input), type).toBe(false);
    }
    expect(isEditableTarget(document.createElement("select"))).toBe(false);
  });
});

describe("selectsWholeEditor", () => {
  it("is Ctrl/Cmd+A outside a text field, on any keyboard layout", () => {
    const button = document.createElement("button");
    const field = document.createElement("textarea");
    expect(selectsWholeEditor(key("a", { ctrlKey: true, target: button }))).toBe(true);
    expect(selectsWholeEditor(key("ф", { code: "KeyA", metaKey: true, target: button }))).toBe(true);
    expect(selectsWholeEditor(key("a", { ctrlKey: true, target: field }))).toBe(false);
    expect(selectsWholeEditor(key("a", { target: button }))).toBe(false);
    expect(selectsWholeEditor(key("s", { ctrlKey: true, target: button }))).toBe(false);
  });
});
