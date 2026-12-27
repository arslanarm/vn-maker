import type { FixTarget } from "../gen/FixTarget";
import { useEditor } from "../store";
import { setSceneStepIndex } from "../v2/stage";
import { errorMessage } from "../errors";

export function targetStepIndex(target: FixTarget): number | null {
  return target.kind === "story_field" && target.stepIndex != null ? target.stepIndex : null;
}

export function navigateToTarget(target: FixTarget, opts: { keepTab?: boolean } = {}): boolean {
  const state = useEditor.getState();
  const set = useEditor.setState;
  switch (target.kind) {
    case "story_field": {
      if (!opts.keepTab) state.openSceneInEditor(target.sceneId);
      set({ sceneId: target.sceneId, requestedStep: target.stepIndex != null ? { sceneId: target.sceneId, step: target.stepIndex } : null, requestedField: target.field || null });
      if (target.stepIndex != null) setSceneStepIndex(target.stepIndex);
      return true;
    }
    case "story_scene":
      if (!opts.keepTab) state.openSceneInEditor(target.sceneId);
      set({ sceneId: target.sceneId });
      return true;
    case "theme_field":
      if (!opts.keepTab) state.setTab("theme");
      set({ requestedThemeField: target.path, requestedScreensField: null });
      return true;
    case "theme_reset":
      if (!opts.keepTab) state.setTab("theme");
      set({ requestedThemeField: null, requestedScreensField: null, requestedThemeReset: true });
      return true;
    case "screens_field":
      if (!opts.keepTab) state.setTab("theme");
      set({ requestedScreensField: target.path, requestedThemeField: null, ...(target.elementId ? { visualSelectedId: target.elementId } : {}) });
      return true;
    case "screens_element":
      if (!opts.keepTab) state.setTab("theme");
      set({ visualSelectedId: target.elementId });
      return true;
    case "asset":
      if (!opts.keepTab) {
        set({ requestedAsset: target.assetPath, requestedLibraryFilter: target.filter ?? null });
        state.setTab("library");
      }
      return true;
    case "project_field":
      if (!opts.keepTab) {
        set({ requestedProjectField: target.field });
        state.setTab("project");
      }
      return true;
    case "export_target":
      if (!opts.keepTab) {
        set({ requestedExportTarget: target.target });
        state.setTab("export");
      }
      return true;
    case "project_folder":
      if (!opts.keepTab) {
        if (state.api?.projectReveal) void state.api.projectReveal().catch((error: unknown) => set({ notice: errorMessage(error), noticeKey: null, noticeTone: "error" }));
        else set({ notice: "Open the project folder from the Welcome screen or your file manager.", noticeKey: null, noticeTone: "info" });
      }
      return true;
    case "none":
    default:
      return false;
  }
}

export function targetIsFixable(target: FixTarget | undefined): boolean {
  return Boolean(target && target.kind !== "none");
}
