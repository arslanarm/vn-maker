/** Where a menu opened on the stage goes. */

export type Box = { left: number; top: number; width: number; height: number };

/** Between a menu and its button, and between the menu and the stage's edge. */
const GAP = 4;
export const STAGE_MENU_HEIGHT = 240;
/** Less than this of a menu is no use: the page is scrolled to it instead. */
const LEAST = 80;

/**
 * Under its button, over it when there is no room under it, and never outside
 * the stage. Where neither side has room for all of it, the larger one, and the
 * menu scrolls. All in the stage's own pixels; `height` is the menu's full one.
 *
 * `seen` is the part of the stage between the bars of a narrow window: the menu
 * stays in it, unless too little of the stage is seen on either side.
 */
export function stageMenuPlace({ stage, button, menu, end = false, seen }: {
  stage: { width: number; height: number };
  button: Box;
  menu: { width: number; height: number };
  /** Lined up with the button's right edge instead of its left. */
  end?: boolean;
  seen?: { top: number; bottom: number };
}): { left: number; top: number; maxHeight: number } {
  const wanted = Math.min(menu.height, STAGE_MENU_HEIGHT);
  const room = (top: number, bottom: number) => ({ under: bottom - (button.top + button.height) - 2 * GAP, over: button.top - top - 2 * GAP });
  const whole = room(0, stage.height);
  const part = seen ? room(Math.max(0, seen.top), Math.min(stage.height, seen.bottom)) : whole;
  const { under, over } = Math.max(part.under, part.over) >= Math.min(wanted, LEAST) ? part : whole;
  const below = wanted <= under || under >= over;
  const maxHeight = Math.max(0, Math.min(STAGE_MENU_HEIGHT, below ? under : over));
  const left = end ? button.left + button.width - menu.width : button.left;
  return {
    left: Math.max(GAP, Math.min(left, stage.width - menu.width - GAP)),
    top: below ? button.top + button.height + GAP : button.top - GAP - Math.min(wanted, maxHeight),
    maxHeight,
  };
}
