import { useEffect, useMemo, useState } from "react";
import type { StylePreset, Theme } from "../api/types";
import { stillDelay } from "../visual/stillRules";
import type { StillRequest } from "../visual/stageProtocol";
import type { PreviewGameState, PreviewScreenId } from "../screens/preview-intent";
import { mergeStylePreset, styleHasBlockingIssues, type MergedStylePreview } from "./style";

/** The project's theme with a style over it, in memory only. Styles never carry
 * content words: the project's strings are kept exactly. `previous`: the style
 * the theme wears now, whose files are not the artist's (#cy9e4fyb). */
export async function styledTheme(
  preset: StylePreset,
  theme: Theme,
  assets: string[],
  saved: Theme | null,
  previous: StylePreset | null = null,
): Promise<MergedStylePreview> {
  const merged = await mergeStylePreset(preset, theme, assets, previous);
  const next = { ...merged.theme } as Theme;
  if (saved?.strings !== undefined) next.strings = saved.strings;
  else if (saved !== null) delete next.strings;
  return { ...merged, theme: next };
}

/** What to ask the player for each style card: the screen on the stage in that
 * style. A style this project cannot use has no entry and keeps its drawn window. */
export function useStyleStills(
  presets: StylePreset[],
  theme: Theme,
  assets: string[],
  saved: Theme | null,
  screen: PreviewScreenId,
  state: PreviewGameState,
  previous: StylePreset | null = null,
): { requests: Map<string, StillRequest>; ready: boolean } {
  const [themes, setThemes] = useState<Map<string, Theme>>(new Map());
  /** The first looks are merged: until then the cards keep their last pictures. */
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void Promise.all(
        presets.map(async (preset) => {
          const styled = await styledTheme(preset, theme, assets, saved, previous).catch(() => null);
          return styled && !styleHasBlockingIssues(styled.issues) ? ([preset.id, styled.theme] as const) : null;
        }),
      ).then((entries) => {
        if (cancelled) return;
        setThemes(new Map(entries.filter((entry) => entry !== null)));
        setReady(true);
      });
    }, stillDelay(themes.size > 0));
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // `themes.size` only picks the delay.
  }, [presets, theme, assets, saved, previous]);
  const requests = useMemo(
    () =>
      new Map(
        [...themes].map(([id, look]) => [
          id,
          { screen, ...(screen === "game" ? { state } : {}), theme: look, large: true },
        ]),
      ),
    [themes, screen, state],
  );
  return { requests, ready };
}
