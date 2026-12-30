// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { previewCache, previewFor } from "./assets/preview";
import "./projectReset";
import { useHotspotEdit } from "./scene/hotspot-edit";
import { useEditor } from "./store";
import { getSceneExitSelected, getScenePanel, getSceneStepIndex, setSceneExitSelected, setScenePanel, setSceneStepIndex } from "./v2/stage";
import { useStage } from "./visual/stageSession";

it("nothing kept outside the store goes on to the next project", async () => {
  const picture = vi.spyOn(useEditor.getState().api, "assetPreview").mockImplementation(async () => "data:first");
  expect(await previewFor("assets/bg/room.png")).toBe("data:first");
  picture.mockImplementation(async () => "data:second");
  setSceneStepIndex(3);
  setSceneExitSelected(true);
  setScenePanel("exit");
  useHotspotEdit.setState({ stepId: "zones", index: 1, tool: "rect", playerView: true });
  useStage.setState({ lineText: "line", shelfTab: "sound", note: { text: "Removed" } as never, keepsLayers: true });

  useEditor.setState((state) => ({ openings: state.openings + 1 }));

  expect(await previewFor("assets/bg/room.png")).toBe("data:second");
  expect([getSceneStepIndex(), getSceneExitSelected(), getScenePanel()]).toEqual([0, false, null]);
  expect(useHotspotEdit.getState()).toMatchObject({ stepId: null, index: null, tool: "select", playerView: false });
  // What the player has said about itself stays: the templates are the same.
  expect(useStage.getState()).toMatchObject({ lineText: null, shelfTab: "pictures", note: null, keepsLayers: true });
  previewCache.clear();
});
