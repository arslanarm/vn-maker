import type { Screens } from "../gen/Screens";

/** Plain default for a project without screens.json content. */
export function emptyScreens(): Screens {
  return { screens_version: 1, jukebox: { tracks: [] } };
}

/** Deep plain-data clone so snapshots stay undo-friendly and never share refs. */
export function cloneScreens(screens: Screens): Screens {
  return JSON.parse(JSON.stringify(screens)) as Screens;
}

/** Mirror of `Screens::is_empty` in vn-core: no content means no screens.json. */
export function screensHaveContent(screens: Screens | null | undefined): boolean {
  if (!screens) return false;
  return Boolean(
    screens.splash?.length ||
      screens.help?.length ||
      screens.credits?.length ||
      screens.jukebox?.tracks?.length ||
      screens.achievements?.length ||
      screens.extras_order?.length,
  );
}

/**
 * Immutable patch helper: accepts a plain partial `Screens` or an updater
 * function and returns a fresh plain object (input is never mutated).
 */
export function patchScreensData(
  current: Screens | null | undefined,
  patch: Partial<Screens> | ((screens: Screens) => Screens),
): Screens {
  const base = current ? cloneScreens(current) : emptyScreens();
  const next =
    typeof patch === "function"
      ? patch(cloneScreens(base))
      : { ...base, ...(JSON.parse(JSON.stringify(patch)) as Partial<Screens>) };
  return cloneScreens(next as Screens);
}
