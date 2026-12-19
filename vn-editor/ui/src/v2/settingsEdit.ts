// Pure edits behind a settings row's fields and "Reset" (All settings and the
// Design inspector). Each one is built from the store's theme or screens at
// the key or click, not the drawn ones (#ywu3cd6a).
import type { Theme } from "../api/types";
import type { Screens } from "../gen/Screens";
import { emptyScreens } from "../project/screens";
import { defaultAt } from "../theme/defaults";
import { screensEditor, themeEditor } from "../theme/editNow";
import { updateSettingDocument } from "../theme/inspector";
import type { Setting } from "../theme/settingsCatalog";
import { getValueAtPath, removeThemePaths } from "../theme/themeEdit";

type Doc = Theme | Screens;

/** A row's edit or Reset, built from the store's theme or screens at the key
 * or click, not the drawn ones (#ywu3cd6a). */
export function settingsEditor(
  theme: Theme,
  screens: Screens,
  onTheme: (next: Theme) => void,
  onScreens: (next: Screens) => void,
  stored: { theme: () => Theme | null | undefined; screens: () => Screens | null | undefined },
): (isScreens: boolean, change: (now: Doc) => Doc) => void {
  const themeEdit = themeEditor(stored.theme, theme, onTheme);
  const screensEdit = screensEditor(stored.screens, screens, onScreens);
  return (isScreens, change) => {
    if (isScreens) screensEdit((now) => change(now) as Screens);
    else themeEdit((now) => change(now) as Theme);
  };
}

export function resetPaths({
  paths,
  setting,
  document,
  isScreens,
  owner,
}: {
  paths: string[];
  setting: Setting;
  document: Doc;
  isScreens: boolean;
  owner?: string | null;
}): Doc {
  let next: any = document;
  for (const path of paths) {
    const def = isScreens ? getValueAtPath(emptyScreens(), path) : defaultAt(path);
    if (def === undefined) {
      // Named styles and optional blocks have no entry in DEFAULT_THEME:
      // remove the key so vn-core's default applies. Shadow colour reset removes
      // the whole shadow; resetting its shift or softness restores that field's
      // default while keeping the rest of the shadow.
      const segments = path.split(".");
      const shadowIndex = segments.indexOf("shadow");
      if (shadowIndex >= 0) {
        const shadowPath = segments.slice(0, shadowIndex + 1).join(".");
        const field = segments[segments.length - 1];
        if (field === "color" || field === "shadow" || shadowIndex === segments.length - 1) {
          next = removeThemePaths(next, [shadowPath]);
          continue;
        }
        const current = getValueAtPath(next, shadowPath);
        const base = current && typeof current === "object" ? (current as Record<string, unknown>) : {};
        const defaults: Record<string, unknown> = { color: "#000000", offset_x: 0, offset_y: 2, blur: 2 };
        const merged: Record<string, unknown> = { ...defaults, ...base };
        if (field === "offset") {
          merged.offset_x = defaults.offset_x;
          merged.offset_y = defaults.offset_y;
        } else if (field in defaults) {
          merged[field] = defaults[field];
        } else {
          next = removeThemePaths(next, [shadowPath]);
          continue;
        }
        next = updateSettingDocument(next, { ...setting, path: shadowPath, show: undefined }, merged, isScreens, owner);
        continue;
      }
      const outlineIndex = segments.indexOf("outline");
      const removePath =
        outlineIndex >= 0 && outlineIndex < segments.length - 1
          ? segments.slice(0, outlineIndex + 1).join(".")
          : path;
      next = removeThemePaths(next, [removePath]);
      continue;
    }
    next = updateSettingDocument(next, { ...setting, path, show: undefined }, def, isScreens, owner);
  }
  return next;
}
