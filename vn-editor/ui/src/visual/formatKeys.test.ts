import { describe, expect, it } from "vitest";
import { formatFlagKey, physicalLetter } from "./formatKeys";

describe("formatFlagKey", () => {
  it("maps Ctrl/Cmd+B, I and U to their flags, in either letter case", () => {
    expect(formatFlagKey({ key: "b", ctrlKey: true })).toBe("b");
    expect(formatFlagKey({ key: "I", metaKey: true })).toBe("i");
    expect(formatFlagKey({ key: "U", ctrlKey: true, metaKey: true })).toBe("u");
    expect(formatFlagKey({ key: "B", metaKey: true })).toBe("b");
  });

  it("uses the physical key code in the Russian layout", () => {
    expect(formatFlagKey({ key: "и", code: "KeyB", ctrlKey: true })).toBe("b");
    expect(formatFlagKey({ key: "ш", code: "KeyI", ctrlKey: true })).toBe("i");
    expect(formatFlagKey({ key: "г", code: "KeyU", metaKey: true })).toBe("u");
    expect(physicalLetter({ key: "и", code: "KeyB" })).toBe("b");
  });

  it("ignores keys without a modifier, with Shift/Alt, while composing or unrelated", () => {
    expect(formatFlagKey({ key: "b" })).toBeNull();
    expect(formatFlagKey({ key: "b", ctrlKey: true, shiftKey: true })).toBeNull();
    expect(formatFlagKey({ key: "b", ctrlKey: true, altKey: true })).toBeNull();
    expect(formatFlagKey({ key: "b", code: "KeyB", ctrlKey: true, isComposing: true })).toBeNull();
    expect(formatFlagKey({ key: "x", code: "KeyX", ctrlKey: true })).toBeNull();
    expect(formatFlagKey({ key: "с", code: "KeyS", ctrlKey: true })).toBeNull();
  });
});
