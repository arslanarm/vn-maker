import { CONTROL_SOUNDS, SETTINGS } from "./settingsCatalog";
import { getValueAtPath, setValueAtPath } from "./themeEdit";
import type { Theme } from "./defaults";

/** The sounds of tabs and small controls that play only while `CONTROL_SOUNDS` is on. */
export const CONTROL_SOUND_PATHS: readonly string[] = SETTINGS.filter((setting) => setting.controlSound).map((setting) => setting.path);

const sound = (theme: Theme | null, path: string): string | null => {
  const value = theme ? getValueAtPath(theme, path) : null;
  return typeof value === "string" && value !== "" ? value : null;
};

/**
 * `next` with the control sounds switched on when this edit chose one of their
 * sounds. Opening, undoing or clearing a sound never turns it on, so older
 * projects stay as they were until the author picks a sound.
 */
export function withControlSounds(previous: Theme | null, next: Theme): Theme {
  if (getValueAtPath(next, CONTROL_SOUNDS) === true) return next;
  const chosen = CONTROL_SOUND_PATHS.some((path) => {
    const now = sound(next, path);
    return now !== null && now !== sound(previous, path);
  });
  return chosen ? setValueAtPath(next, CONTROL_SOUNDS, true) : next;
}
