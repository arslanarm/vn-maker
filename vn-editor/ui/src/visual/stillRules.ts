/** Small decisions behind the still pictures on cards. */

/** Wait after the last change before a card that has a picture asks again. */
export const STILL_REFRESH_MS = 800;

/** An empty card asks at once; one with a picture waits until edits pause. */
export function stillDelay(hasPicture: boolean): number {
  return hasPicture ? STILL_REFRESH_MS : 0;
}

/** Card names: one per thing shown, whatever it looks like at the moment. */
export const stillCard = {
  moment: (scene: string, step: string) => `moment:${scene}:${step}`,
  exitChoice: (scene: string) => `exit:${scene}`,
  screen: (screen: string, state: string) =>
    screen === "game" ? `screen:game:${state}` : `screen:${screen}`,
  style: (style: string, screen: string, state: string) =>
    `style:${style}:${stillCard.screen(screen, state)}`,
};

/** How long the pointer rests on a card before its large picture opens. */
export const HOVER_DELAY_MS = 250;

/**
 * Wait before a card's large picture opens, or null for none: the selected
 * screen is on the stage already. The pointer waits, so crossing the strip
 * shows nothing; a neighbour of an open (or just left) picture does not, and
 * neither does the keyboard.
 */
export function hoverPreviewDelay(
  by: "pointer" | "keyboard",
  card: { selected: boolean; sinceOpen: number },
): number | null {
  if (card.selected) return null;
  return by === "keyboard" || card.sinceOpen < HOVER_DELAY_MS ? 0 : HOVER_DELAY_MS;
}

/** Place the large picture above its card, inside the window and never over it. */
export function hoverPreviewPlace(
  card: { left: number; top: number; width: number },
  width: number,
  viewport: { width: number; height: number },
): { left: number; bottom: number; width: number } {
  const fit = Math.min(width, viewport.width - 16);
  const centred = card.left + card.width / 2 - fit / 2;
  return {
    left: Math.round(Math.max(8, Math.min(centred, viewport.width - fit - 8))),
    bottom: Math.round(viewport.height - card.top + 8),
    width: fit,
  };
}
