import { BUTTON_STYLE_ROOTS, BUTTON_STYLE_ITEM_ROOTS, clearOptionalStyle, customizeOptionalStyle, isButtonStyle as isButtonStyleForTest } from "./blockForms";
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

import { buttonRootsFromFields } from "./blockForms";
import { DEFAULT_THEME } from "./defaults";
it("explicit ButtonStyle roots are present in DEFAULT_THEME and exclude QuickItemStyle", () => {
  const theme = structuredClone(DEFAULT_THEME) as any;
  // Optional slots (side tab/close button/hover/disabled) are absent by default;
  // the editor creates them via Customize, so provide a ButtonStyle copy here.
  for (const root of BUTTON_STYLE_ROOTS) {
    const keys = root.split("."); let cur: any = theme;
    for (const k of keys.slice(0, -1)) cur = cur[k] ??= {};
    if (!isButtonStyleForTest(cur[keys[keys.length - 1]])) cur[keys[keys.length - 1]] = structuredClone(theme.menus.button);
  }
  const fields = BUTTON_STYLE_ROOTS.flatMap((r) => [`${r}.variant`]);
  fields.push("quick_bar.drawer.item.variant", "options.tabs.items[0].style.variant");
  theme.options.tabs.items = [{ id: "g", label_key: "x", style: structuredClone(theme.menus.button) }];
  const roots = buttonRootsFromFields(fields, theme);
  expect(roots).not.toContain("quick_bar.drawer.item");
  for (const root of BUTTON_STYLE_ROOTS) expect(roots).toContain(root);
  expect(roots).toContain("options.tabs.items[0].style");
  expect(BUTTON_STYLE_ITEM_ROOTS).toContain("options.tabs.items[].style");
});
it("customize copies normal into hover/disabled and reset removes the optional field", () => {
  const theme = structuredClone(DEFAULT_THEME) as any;
  theme.options = theme.options ?? { tabs: {} };
  theme.options.tabs = theme.options.tabs ?? {};
  theme.options.tabs.style = structuredClone(theme.menus.button);
  const withHover = customizeOptionalStyle(theme, "options.tabs", "hover");
  expect(withHover.options.tabs.hover).toEqual(theme.options.tabs.style.normal);
  const cleared = clearOptionalStyle(withHover, "options.tabs", "hover");
  expect(cleared.options.tabs.hover).toBeUndefined();
});
