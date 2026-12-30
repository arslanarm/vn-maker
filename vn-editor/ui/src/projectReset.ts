/** What belongs to the open project but is kept outside the editor's store:
 * pictures by their path (another project has its own `bg/room.png`), what is
 * selected on the stage, half-done gestures. */
import { previewCache } from "./assets/preview";
import { invalidateAnimationCache } from "./components/AnimatedImage";
import { useHotspotEdit } from "./scene/hotspot-edit";
import { useEditor } from "./store";
import { forgetListNote } from "./v2/ListBlock";
import { setSceneExitSelected, setScenePanel, setSceneStepIndex, setThemeGameState, setThemeScreen, setThemeStylePreview } from "./v2/stage";
import { forgetPictureShapes } from "./visual/pictureShape";
import { resetStageSession } from "./visual/stageSession";
import { stills } from "./visual/stills";

export function resetProjectSession() {
  previewCache.clear();
  invalidateAnimationCache();
  forgetPictureShapes();
  stills.clear();
  setSceneStepIndex(0);
  setSceneExitSelected(false);
  setScenePanel(null);
  setThemeScreen("title");
  setThemeGameState("normal");
  setThemeStylePreview(null);
  useHotspotEdit.setState(useHotspotEdit.getInitialState(), true);
  forgetListNote();
  resetStageSession();
}

useEditor.subscribe((state, before) => {
  if (state.openings !== before.openings) resetProjectSession();
});
