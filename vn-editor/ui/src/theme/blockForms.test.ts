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
it("discovers ButtonStyle roots by full shape, not QuickItemStyle.variant", () => {
  const theme = structuredClone(DEFAULT_THEME) as any;
  theme.menus.tabs = { style: structuredClone(theme.menus.button), hover: structuredClone(theme.menus.button) };
  theme.save_slots.pages.page_arrows = structuredClone(theme.menus.button);
  theme.extras.jukebox.transport_style = structuredClone(theme.menus.button);
  theme.hotspots.hint_button = { ...(theme.hotspots.hint_button ?? {}), style: structuredClone(theme.menus.button), hover: structuredClone(theme.menus.button) };
  const fields = [
    "quick_bar.drawer.item.variant", "quick_bar.drawer.item.gap",
    "menus.tabs.style.normal.color", "menus.tabs.style.variant", "menus.tabs.hover.variant",
    "save_slots.pages.page_arrows.variant", "extras.jukebox.transport_style.variant",
    "hotspots.hint_button.style.variant", "hotspots.hint_button.hover.variant",
  ];
  const roots = buttonRootsFromFields(fields, theme);
  expect(roots).not.toContain("quick_bar.drawer.item");
  expect(roots).toEqual(expect.arrayContaining([
    "menus.tabs.style", "menus.tabs.hover", "save_slots.pages.page_arrows",
    "extras.jukebox.transport_style", "hotspots.hint_button.style", "hotspots.hint_button.hover",
  ]));
});
