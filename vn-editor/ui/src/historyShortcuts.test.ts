// @vitest-environment jsdom
import { describe, expect, it } from "vitest";
import { historyShortcutAction, isEditableTarget } from "./historyShortcuts";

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
  });

  it("ignores unmodified, alt-modified and unrelated keys", () => {
    expect(historyShortcutAction(key("z"))).toBeNull();
    expect(historyShortcutAction(key("y", { ctrlKey: true, shiftKey: true }))).toBeNull();
    expect(historyShortcutAction(key("z", { ctrlKey: true, altKey: true }))).toBeNull();
    expect(historyShortcutAction(key("s", { ctrlKey: true }))).toBeNull();
  });
});

describe("isEditableTarget", () => {
  it("recognizes inputs, textareas, selects and contenteditable", () => {
    for (const tag of ["input", "textarea", "select"]) {
      expect(isEditableTarget(document.createElement(tag))).toBe(true);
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
});
