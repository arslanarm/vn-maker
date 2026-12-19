// The editor store's theme and screens now, for `themeEditor`/`screensEditor`
// (theme/editNow.ts). `undefined` without a project.
import type { Screens } from "../gen/Screens";
import { useEditor } from "../store";
import type { Theme } from "../theme/defaults";

export function storedTheme(): Theme | null | undefined {
  const snapshot = useEditor.getState().snapshot;
  return snapshot ? snapshot.theme : undefined;
}

export function storedScreens(): Screens | null | undefined {
  const snapshot = useEditor.getState().snapshot;
  return snapshot ? snapshot.screens : undefined;
}
