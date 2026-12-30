// @vitest-environment jsdom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { StageMenu } from "./StageMenu";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
let root: Root;
let stage: HTMLDivElement;

/** Send one event at the stage; true when it got there untouched. */
function send(type: string): boolean {
  const seen = vi.fn();
  stage.addEventListener(type, seen);
  const event = new MouseEvent(type, { bubbles: true, cancelable: true, button: 0 });
  act(() => void stage.dispatchEvent(event));
  stage.removeEventListener(type, seen);
  return seen.mock.calls.length === 1 && !event.defaultPrevented;
}

describe("a press on the stage that closes a menu", () => {
  beforeEach(() => {
    stage = document.createElement("div");
    stage.className = "stage-overlay";
    const owner = document.createElement("div");
    stage.appendChild(owner);
    document.body.appendChild(stage);
    root = createRoot(owner);
    const close = () => root.render(null);
    act(() => root.render(createElement(StageMenu, { role: "menu", label: "Menu", testId: "menu", onClose: close, children: null })));
  });

  afterEach(() => {
    act(() => root.unmount());
    stage.remove();
  });

  it("keeps the mouse press from the stage, and only that one", () => {
    expect(send("pointerdown")).toBe(false);
    expect(stage.querySelector("[data-testid=menu]")).toBeNull();
    expect(send("mousedown")).toBe(false);
    send("pointerup");
    expect(send("mousedown")).toBe(true);
  });

  it.each(["pointerup", "pointercancel"])("leaves the next press alone when none came before %s", (end) => {
    expect(send("pointerdown")).toBe(false);
    send(end);
    expect(send("mousedown")).toBe(true);
  });
});
