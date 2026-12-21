import { describe, expect, it } from "vitest";
import { afterInsert, moveTarget, panelKind, selectionAfterDelete, selectionAfterMove, stepKeyIntent } from "./stepActions";

describe("step actions in the strip", () => {
  it("reads Alt+↑/↓ as a move and Delete as a delete; nothing else", () => {
    expect(stepKeyIntent({ key: "ArrowUp", altKey: true })).toBe("earlier");
    expect(stepKeyIntent({ key: "ArrowDown", altKey: true })).toBe("later");
    expect(stepKeyIntent({ key: "Delete", altKey: false })).toBe("delete");
    expect(stepKeyIntent({ key: "ArrowUp", altKey: false })).toBeNull();
    expect(stepKeyIntent({ key: "ArrowLeft", altKey: true })).toBeNull();
    expect(stepKeyIntent({ key: "Backspace", altKey: false })).toBeNull();
    expect(stepKeyIntent({ key: "Delete", altKey: false, ctrlKey: true })).toBeNull();
    expect(stepKeyIntent({ key: "ArrowUp", altKey: true, shiftKey: true })).toBeNull();
  });

  it("moves one place and stops at the ends", () => {
    expect(moveTarget(2, "earlier", 5)).toBe(1);
    expect(moveTarget(2, "later", 5)).toBe(3);
    expect(moveTarget(0, "earlier", 5)).toBeNull();
    expect(moveTarget(4, "later", 5)).toBeNull();
  });

  it("keeps the selection on the same step through a move", () => {
    expect(selectionAfterMove(2, 2, 4)).toBe(4);
    expect(selectionAfterMove(3, 1, 4)).toBe(2);
    expect(selectionAfterMove(1, 3, 0)).toBe(2);
    expect(selectionAfterMove(0, 2, 4)).toBe(0);
  });

  it("selects the step before a deleted one", () => {
    expect(selectionAfterDelete(3)).toBe(2);
    expect(selectionAfterDelete(0)).toBe(0);
  });

  it("shows the step's own panel only when asked, and the ending when it is selected", () => {
    expect(panelKind(null, { type: "background" })).toBe("shelf");
    expect(panelKind("step", undefined)).toBe("shelf");
    expect(panelKind("step", { type: "line" })).toBe("line");
    expect(panelKind("step", { type: "choice" })).toBe("choice");
    expect(panelKind("step", { type: "jump" })).toBe("form");
    expect(panelKind("exit", { type: "line" })).toBe("exit");
  });
});

describe("after a step is added from the strip (QA M5)", () => {
  it("types a new line on the stage and opens every other new step's panel", () => {
    expect(afterInsert({ type: "line" })).toBe("type");
    expect(afterInsert({ type: "choice" })).toBe("answer");
    expect(afterInsert({ type: "set" })).toBe("panel");
    expect(afterInsert(undefined)).toBeNull();
    expect(panelKind("step", { type: "choice" })).toBe("choice");
  });
});
