import { describe, expect, it } from "vitest";
import {
  addDecoration,
  buttonRootsFromFields,
  buttonStateView,
  canonicalButton,
  clearOptionalStyle,
  customizeOptionalStyle,
  dimmedDisabled,
  isButtonStyle,
  moveDecoration,
  removeDecoration,
  setButtonState,
  BUTTON_STYLE_ROOTS,
} from "./blockForms";
import { DEFAULT_THEME } from "./defaults";
import anchors from "./decoration-anchors.json";
import { DECORATION_ANCHORS, isColorThemePath, isImageThemePath } from "./blockForms";
import { flattenTheme } from "./groups";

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
  it("canonical output omits a disabled state equal to dimmed normal", () => {
    const normal = { color: "#141a28", opacity: 0.8 };
    expect(canonicalButton({ normal, disabled: dimmedDisabled(normal) })).toEqual({ normal });
    expect(canonicalButton({ normal, disabled: { color: "#fff", opacity: 0.4 } }).disabled).toBeDefined();
  });
  it("explicit ButtonStyle roots exclude non-ButtonStyle and QuickItemStyle", () => {
    const theme = structuredClone(DEFAULT_THEME) as any;
    for (const root of BUTTON_STYLE_ROOTS) {
      const keys = root.split("."); let cur: any = theme;
      for (const k of keys.slice(0, -1)) cur = cur[k] ??= {};
      if (!isButtonStyle(cur[keys[keys.length - 1]])) cur[keys[keys.length - 1]] = structuredClone(theme.menus.button);
    }
    const fields = BUTTON_STYLE_ROOTS.flatMap((r) => [`${r}.variant`]);
    fields.push("quick_bar.drawer.item.variant", "menus.tabs.style.variant");
    const roots = buttonRootsFromFields(fields, theme);
    expect(roots).not.toContain("quick_bar.drawer.item");
    expect(roots).not.toContain("menus.tabs.style");
    for (const root of BUTTON_STYLE_ROOTS) expect(roots).toContain(root);
    expect(BUTTON_STYLE_ROOTS.some((r) => /\.tabs\.(hover|disabled)$/.test(r))).toBe(false);
  });
  it("customize copies the full ButtonStyle into hover and reset removes it", () => {
    const theme = structuredClone(DEFAULT_THEME) as any;
    theme.hotspots.hint_button = { ...(theme.hotspots.hint_button ?? {}), style: structuredClone(theme.menus.button) };
    const withHover = customizeOptionalStyle(theme, "hotspots.hint_button", "hover");
    expect(isButtonStyle(withHover.hotspots.hint_button.hover)).toBe(true);
    expect(withHover.hotspots.hint_button.hover).toEqual(theme.hotspots.hint_button.style);
    const cleared = clearOptionalStyle(withHover, "hotspots.hint_button", "hover");
    expect(cleared.hotspots.hint_button.hover).toBeUndefined();
  });
});

it("decoration anchor list matches the core fixture", () => {
  expect([...DECORATION_ANCHORS]).toEqual(anchors);
});
it("drawer frame background is a colour and image fields are explicit", () => {
  const paths = flattenTheme(DEFAULT_THEME);
  expect(isColorThemePath("quick_bar.drawer.frame.background")).toBe(true);
  expect(isImageThemePath("quick_bar.drawer.frame.background")).toBe(false);
  expect(isImageThemePath("quick_bar.drawer.frame.image")).toBe(true);
  expect(isImageThemePath("title.background")).toBe(true);
  expect(isImageThemePath("extras.divider.image")).toBe(true);
  for (const path of paths) {
    expect(isColorThemePath(path) && isImageThemePath(path)).toBe(false);
  }
  for (const color of paths.filter(isColorThemePath)) expect(isImageThemePath(color)).toBe(false);
});

it("background paths follow the core type: only title.background is an image", () => {
  expect(isImageThemePath("title.background")).toBe(true);
  for (const path of [
    "quick_bar.drawer.frame.background",
    "save_slots.card.background",
    "extras.achievements.card.background",
    "hotspots.tooltip.background",
    "hotspots.progress.background",
    "inserts.styles.plain.background",
  ]) {
    expect(isColorThemePath(path)).toBe(true);
    expect(isImageThemePath(path)).toBe(false);
  }
});
