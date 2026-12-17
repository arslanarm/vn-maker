// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { swallowNextClick } from "./clickGuard";

function click() {
  const event = new MouseEvent("click", { bubbles: true, cancelable: true });
  window.dispatchEvent(event);
  return event.defaultPrevented;
}

describe("swallowNextClick", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("keeps guarding after Escape for a mouse held longer than one second", () => {
    vi.useFakeTimers();
    swallowNextClick({ waitForPointerUp: true });
    vi.advanceTimersByTime(2500);

    // A held mouse still swallows the release click, then lets later clicks through.
    window.dispatchEvent(new Event("pointerup"));
    expect(click()).toBe(true);
    vi.advanceTimersByTime(1);
    expect(click()).toBe(false);
  });

  it("lifts the guard on pointercancel or blur", () => {
    swallowNextClick({ waitForPointerUp: true });
    window.dispatchEvent(new Event("pointercancel"));
    expect(click()).toBe(false);

    swallowNextClick({ waitForPointerUp: true });
    window.dispatchEvent(new Event("blur"));
    expect(click()).toBe(false);
  });

  it("swallows only the click in the same task after a normal drag finish", () => {
    vi.useFakeTimers();
    swallowNextClick();
    expect(click()).toBe(true);
    vi.advanceTimersByTime(0);
    expect(click()).toBe(false);
  });
});
