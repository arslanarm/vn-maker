import type { FixTarget } from "../gen/FixTarget";
import { useEditor } from "../store";
import { setSceneStepIndex } from "../v2/stage";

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
      set({ requestedThemeField: null, requestedScreensField: null });
      window.dispatchEvent(new CustomEvent("vn-focus-theme-reset"));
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
        state.setTab("library");
        window.dispatchEvent(new CustomEvent("vn-open-asset", { detail: { path: target.assetPath } }));
      }
      return true;
    case "project_field":
      if (!opts.keepTab) {
        state.setTab("project");
        window.dispatchEvent(new CustomEvent("vn-focus-project-field", { detail: { field: target.field } }));
      }
      return true;
    case "export_target":
      if (!opts.keepTab) {
        state.setTab("export");
        window.dispatchEvent(new CustomEvent("vn-export-target", { detail: { target: target.target, action: target.action } }));
      }
      return true;
    case "project_folder":
      window.dispatchEvent(new CustomEvent("vn-open-project-folder"));
      return true;
    case "none":
    default:
      return false;
  }
}

export function targetIsFixable(target: FixTarget | undefined): boolean {
  return Boolean(target && target.kind !== "none");
}
