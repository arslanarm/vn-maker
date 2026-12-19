import { describe, expect, it } from "vitest";
import { formatFlagKey } from "./formatKeys";

describe("formatFlagKey", () => {
  it("maps Ctrl/Cmd+B, I and U to their flags, in either letter case", () => {
    expect(formatFlagKey({ key: "b", ctrlKey: true })).toBe("b");
    expect(formatFlagKey({ key: "I", metaKey: true })).toBe("i");
    expect(formatFlagKey({ key: "U", ctrlKey: true, metaKey: true })).toBe("u");
    expect(formatFlagKey({ key: "B", metaKey: true })).toBe("b");
  });

  it("ignores keys without a modifier or with Shift/Alt", () => {
    expect(formatFlagKey({ key: "b" })).toBeNull();
    expect(formatFlagKey({ key: "b", ctrlKey: true, shiftKey: true })).toBeNull();
    expect(formatFlagKey({ key: "b", ctrlKey: true, altKey: true })).toBeNull();
    expect(formatFlagKey({ key: "x", ctrlKey: true })).toBeNull();
  });
});
