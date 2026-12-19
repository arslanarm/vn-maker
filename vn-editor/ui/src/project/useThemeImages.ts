import { useMemo } from "react";
import { useEditor } from "../store";
import { rememberThemeImages, type Earlier, type Slices } from "./themeImages";

/** The live slices and what this session has seen of the project's pictures. */
export function useThemeImageSlices(): { slices: Slices | null; earlier: Earlier } {
  const snapshot = useEditor((state) => state.snapshot);
  const path = useEditor((state) => state.path);
  return useMemo(() => {
    if (!snapshot) return { slices: null, earlier: { moments: new Set<string>(), look: new Set<string>() } };
    const slices = { project: snapshot.project, theme: snapshot.theme, screens: snapshot.screens, assets: snapshot.assets };
    const key = `${path ?? ""}|${snapshot.project.meta.game_id ?? snapshot.project.meta.title}`;
    return { slices, earlier: rememberThemeImages(key, slices) };
  }, [snapshot, path]);
}
