import { t } from "../i18n";
import { useEditor } from "../store";
import { Segments } from "../v2/controls";
import { GAME_WINDOWS, gameWindowMatters, useGameWindow, type GameWindowId } from "../visual/gameWindow";

const OPTIONS = (Object.keys(GAME_WINDOWS) as GameWindowId[])
  .map((value) => ({ value, label: `${GAME_WINDOWS[value].width}×${GAME_WINDOWS[value].height}` }));

/** At the end of the cards in Screens: the window the stage shows the game in. */
export function GameWindowSwitch() {
  // The project's own look: a style tried on must not move the cards.
  const matters = useEditor((state) => gameWindowMatters(state.snapshot?.theme));
  const size = useGameWindow((state) => state.size);
  if (!matters) return null;
  return (
    <div className="v2-game-window" data-testid="game-window" title={t("preview.gameWindow.hint")}>
      <span aria-hidden="true">{t("preview.gameWindow")}:</span>
      <Segments label={t("preview.gameWindow")} value={size} options={OPTIONS} onChange={(next) => useGameWindow.setState({ size: next })} />
    </div>
  );
}
