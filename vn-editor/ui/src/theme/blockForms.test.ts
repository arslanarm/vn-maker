import { describe, expect, it } from "vitest";
import {
  addDecoration,
  buttonStateView,
  canonicalButton,
  dimmedDisabled,
  moveDecoration,
  removeDecoration,
  setButtonState,
} from "./blockForms";

describe("design block form mappings", () => {
  it("adds, reorders and removes decorations without mutating input", () => {
    const a = addDecoration([]);
    expect(a).toHaveLength(1);
    const b = addDecoration(a);
    const moved = moveDecoration(b, 1, -1);
    expect(moved).not.toBe(b);
    expect(removeDecoration(moved, 0)).toEqual(a);
  });

  it("shows dimmed normal when disabled is unset and round-trips an explicit state", () => {
    const normal = { color: "#141a28", opacity: 0.8 };
    const button = { normal };
    const view = buttonStateView(button, "disabled");
    expect(view.implicitDisabled).toBe(true);
    expect(view.style).toEqual(dimmedDisabled(normal));
    const explicit = setButtonState(button, "disabled", { color: "#202020" });
    expect(buttonStateView(explicit, "disabled").implicitDisabled).toBe(false);
    expect((explicit.disabled as Record<string, unknown>).color).toBe("#202020");
    expect(canonicalButton(explicit)).toEqual(explicit);
  });

  it("canonical output omits a disabled state equal to the implicit dimmed normal", () => {
    const normal = { color: "#141a28", opacity: 0.8 };
    const button = { normal, disabled: dimmedDisabled(normal) };
    expect(canonicalButton(button)).toEqual({ normal });
    expect(canonicalButton({ normal, disabled: { color: "#fff", opacity: 0.4 } }).disabled).toBeDefined();
  });
});
