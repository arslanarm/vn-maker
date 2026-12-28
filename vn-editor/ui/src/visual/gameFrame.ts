import { useLayoutEffect, useState, type CSSProperties } from "react";

/** The window an exported game opens with, in CSS pixels (vn-player `main.rs`). */
export const GAME_WINDOW = { width: 1280, height: 720 } as const;

export interface FrameSize { width: number; height: number }

/** The stage in CSS pixels, and how many of them one of the player's takes. */
export interface StageFrame extends FrameSize { scale: number }

/** The player's own window inside the preview.
 *
 * With `native` scaling every size of the theme is in screen pixels, so the
 * layout depends on the window: the player gets the game's window, and the
 * preview shows it scaled down as one picture. `stretch` and `fit` scale the
 * layout themselves and keep the preview's own size (null). */
export function gameFrame(stage: FrameSize, scaling: string | null | undefined, window: FrameSize = GAME_WINDOW): (FrameSize & { scaleX: number; scaleY: number }) | null {
  if ((scaling ?? "native") !== "native" || !(stage.width > 0) || !(stage.height > 0)) return null;
  const ratio = (window.width * stage.height) / stage.width;
  // A stage laid out on whole pixels is never exactly 16:9; the window is.
  const height = Math.abs(ratio - window.height) < 2 ? window.height : Math.round(ratio);
  return { width: window.width, height, scaleX: stage.width / window.width, scaleY: stage.height / height };
}

/** The size the editor's own things on the stage need: places in the stage's
 * pixels, letters in the player's (`scale`). */
export function stageFrame(stage: FrameSize, theme: { screen?: unknown } | null | undefined): StageFrame {
  return { ...stage, scale: gameFrame(stage, scalingOf(theme))?.scaleX ?? 1 };
}

const scalingOf = (theme: { screen?: unknown } | null | undefined) =>
  (theme?.screen as { scaling?: string } | null | undefined)?.scaling;

/** A ref for the stage around the preview's iframe, and the iframe's style;
 * undefined leaves the iframe as it is. */
export function useGameFrame(theme: { screen?: unknown } | null | undefined, window: FrameSize = GAME_WINDOW): [(node: HTMLElement | null) => void, CSSProperties | undefined] {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [size, setSize] = useState<FrameSize>({ width: 0, height: 0 });
  useLayoutEffect(() => {
    if (!node) return;
    const measure = () => {
      // Fractions too: a rounded width would leave the letters of a wide stage
      // a third of a pixel off the fields typed over them.
      const box = node.getBoundingClientRect();
      const width = box.width - (node.offsetWidth - node.clientWidth), height = box.height - (node.offsetHeight - node.clientHeight);
      setSize((now) => (now.width === width && now.height === height ? now : { width, height }));
    };
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    observer?.observe(node);
    return () => observer?.disconnect();
  }, [node]);
  const frame = gameFrame(size, scalingOf(theme), window);
  return [setNode, frame ? {
    position: "absolute", left: 0, top: 0, right: "auto", bottom: "auto", maxWidth: "none",
    width: frame.width, height: frame.height,
    transform: `scale(${frame.scaleX}, ${frame.scaleY})`, transformOrigin: "0 0",
  } : undefined];
}
