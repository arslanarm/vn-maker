/** Where a menu opened on the stage goes. */

export type Box = { left: number; top: number; width: number; height: number };

/** Between a menu and its button, and between the menu and the stage's edge. */
const GAP = 4;
export const STAGE_MENU_HEIGHT = 240;

/**
 * Under its button, over it when there is no room under it, and never outside
 * the stage. Where neither side has room for all of it, the larger one, and the
 * menu scrolls. All in the stage's own pixels; `height` is the menu's full one.
 */
export function stageMenuPlace({ stage, button, menu, end = false }: {
  stage: { width: number; height: number };
  button: Box;
  menu: { width: number; height: number };
  /** Lined up with the button's right edge instead of its left. */
  end?: boolean;
}): { left: number; top: number; maxHeight: number } {
  const under = stage.height - (button.top + button.height) - 2 * GAP;
  const over = button.top - 2 * GAP;
  const wanted = Math.min(menu.height, STAGE_MENU_HEIGHT);
  const below = wanted <= under || under >= over;
  const maxHeight = Math.max(0, Math.min(STAGE_MENU_HEIGHT, below ? under : over));
  const left = end ? button.left + button.width - menu.width : button.left;
  return {
    left: Math.max(GAP, Math.min(left, stage.width - menu.width - GAP)),
    top: below ? button.top + button.height + GAP : button.top - GAP - Math.min(wanted, maxHeight),
    maxHeight,
  };
}
