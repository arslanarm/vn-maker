import { useMemo } from "react";
import { useEditor } from "../store";
import { rememberThemeImages, type Slices } from "./themeImages";

/** The live slices and the session's earlier theme pictures. */
export function useThemeImageSlices(): { slices: Slices | null; earlier: ReadonlySet<string> } {
  const snapshot = useEditor((state) => state.snapshot);
  const path = useEditor((state) => state.path);
  return useMemo(() => {
    if (!snapshot) return { slices: null, earlier: new Set<string>() };
    const slices = { project: snapshot.project, theme: snapshot.theme, screens: snapshot.screens, assets: snapshot.assets };
    const key = `${path ?? ""}|${snapshot.project.meta.game_id ?? snapshot.project.meta.title}`;
    return { slices, earlier: new Set(rememberThemeImages(key, slices)) };
  }, [snapshot, path]);
}
