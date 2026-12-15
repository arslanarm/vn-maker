import { create } from "zustand";
import { errorMessage } from "../errors";
import {
  isValidVariableId,
  variableDefault,
  withRenamedVariable,
} from "../project/variables";
import { t } from "../i18n";
import { assetFingerprints, assetsChanged } from "../api/asset-fingerprint";
import type { Issue } from "../gen/Issue";
import type {
  EditorApi,
  PreviewInfo,
  ProjectSnapshot,
  RecentProject,
  Theme,
} from "../api/types";
import type { Project } from "../gen/Project";
import type { Screens } from "../gen/Screens";
import type { Exit } from "../gen/Exit";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import type { Variable } from "../gen/Variable";
import type { VariableKind } from "../gen/VariableKind";
import {
  createExit,
  createScene,
  createStep,
  duplicateStep,
  moveStep,
  removeScene,
  reorderItems,
  reorderStep,
  updateScene,
} from "../scene/model";
import type { StepType } from "../scene/model";
import { cloneScreens, patchScreensData } from "../project/screens";

export type Tab = "scenes" | "project" | "characters" | "assets" | "theme" | "problems" | "export";
export type SceneView = "editor" | "graph";

export interface EditorState {
  api: EditorApi;
  snapshot: ProjectSnapshot | null;
  /// Plain-data screens.json slice (mirrored in snapshot.screens); patching it
  /// never mutates existing objects/arrays so undo snapshots stay valid.
  screens: Screens | null;
  path: string | null;
  recent: RecentProject[];
  infoMock: boolean;
  dirty: boolean;
  saving: boolean;
  error: string | null;
  notice: string | null;
  tab: Tab;
  sceneView: SceneView;
  sceneId: string | null;
  /// Incremented when the graph must centre the selected node (scene editor →
  /// "Show on graph"); the view consumes it once.
  graphFocus: { sceneId: string; seq: number } | null;
  requestedStep: { sceneId: string; step: number } | null;
  requestedField: string | null;
  runtimeIssues: Issue[];
  preview: PreviewInfo | null;
  previewEnded: boolean;
  previewError: string | null;
  loadRecent(): Promise<void>;
  refreshAssets(): Promise<void>;
  openDemo(): Promise<void>;
  openPath(path: string): Promise<void>;
  create(req: {
    parent_dir: string;
    title: string;
    base_width: number;
    base_height: number;
  }): Promise<void>;
  save(): Promise<boolean>;
  saveIfDirty(): Promise<boolean>;
  selectScene(id: string): void;
  openSceneInEditor(id: string): void;
  showSceneOnGraph(id: string): void;
  setTab(tab: Tab): void;
  setSceneView(view: SceneView): void;
  focusIssue(issue: Issue): void;
  clearRequestedStep(): void;
  clearRequestedField(): void;
  setRuntimeIssues(issues: Issue[]): void;
  addIssues(issues: Issue[]): void;
  clearNotices(): void;
  mutateProject(mutator: (project: Project) => Project): void;
  getScreens(): Screens | null;
  setScreens(screens: Screens | null): void;
  patchScreens(patch: Partial<Screens> | ((screens: Screens) => Screens)): void;
  updateScreens(screens: Screens | null): void;
  validateNow(): Promise<void>;
  addScene(): string;
  deleteScene(sceneId: string): void;
  renameScene(sceneId: string, title: string): void;
  setStartScene(sceneId: string): void;
  addStep(sceneId: string, type: StepType): void;
  updateStep(sceneId: string, index: number, step: Step): void;
  removeStep(sceneId: string, index: number): void;
  duplicateAt(sceneId: string, index: number): void;
  moveStepAt(sceneId: string, index: number, delta: number): void;
  reorderStep(sceneId: string, from: number, to: number): void;
  setExit(sceneId: string, exit: Exit): void;
  addVariable(variable: Variable): boolean;
  renameVariable(from: string, to: string): boolean;
  retypeVariable(id: string, kind: VariableKind): void;
  deleteVariable(id: string): void;
  reorderVariables(from: number, to: number): void;
  setVariableDefault(id: string, value: boolean | number | string): void;
  updateTheme(theme: Theme): void;
  startPreview(): Promise<void>;
  closePreview(): void;
  previewStuck(scene: string): void;
  previewFailed(message: string): void;
  previewWarning(message: string): void;
  markPreviewEnded(): void;
}

let validateTimer: ReturnType<typeof setTimeout> | null = null;

function scheduleValidation(get: () => EditorState) {
  if (validateTimer) clearTimeout(validateTimer);
  validateTimer = setTimeout(() => {
    validateTimer = null;
    void get().validateNow();
  }, 300);
}

export function createEditorStore(api: EditorApi) {
  return create<EditorState>((set, get) => ({
    api,
    snapshot: null,
    screens: null,
    path: null,
    recent: [],
    infoMock: true,
    dirty: false,
    saving: false,
    error: null,
    notice: null,
    tab: "scenes",
    sceneView: "editor",
    sceneId: null,
    graphFocus: null,
    requestedStep: null,
    requestedField: null,
    runtimeIssues: [],
    preview: null,
    previewEnded: false,
    previewError: null,
    async loadRecent() {
      try {
        const [recent, info] = await Promise.all([
          api.recentProjects(),
          api.info(),
        ]);
        set({ recent, infoMock: info.mock });
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },
    async refreshAssets() {
      const { snapshot, api } = get();
      if (!snapshot) return;
      try {
        const assets = await api.assetsList();
        const current = get().snapshot;
        if (!current) return;
        if (!assetsChanged(assetFingerprints(snapshot.assets), assetFingerprints(assets))) {
          return;
        }
        set({ snapshot: { ...current, assets } });
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },
    async openDemo() {
      await get().openPath("demo");
    },
    async openPath(path) {
      set({ saving: true, error: null, notice: null });
      try {
        const snapshot = await api.projectOpen(path);
        set({
          snapshot,
          screens: snapshot.screens ?? null,
          path,
          dirty: false,
          saving: false,
          sceneId: snapshot.project.meta.start_scene,
          tab: "scenes",
          graphFocus: null,
        });
        await get().loadRecent();
      } catch (error) {
        set({ saving: false, error: errorMessage(error) });
      }
    },
    async create(req) {
      set({ saving: true, error: null, notice: null });
      try {
        const snapshot = await api.projectCreate(req);
        set({
          snapshot,
          screens: snapshot.screens ?? null,
          path: req.parent_dir,
          dirty: false,
          saving: false,
          sceneId: snapshot.project.meta.start_scene,
          tab: "scenes",
          graphFocus: null,
        });
        await get().loadRecent();
      } catch (error) {
        set({ saving: false, error: errorMessage(error) });
      }
    },
    async save() {
      const { snapshot, api } = get();
      if (!snapshot) return false;
      set({ saving: true, error: null, notice: null });
      try {
        await api.projectSave({
          project: snapshot.project,
          theme: snapshot.theme,
          screens: snapshot.screens,
        });
        set({ saving: false, dirty: false, notice: t("notice.saved") });
        return true;
      } catch (error) {
        set({ saving: false, error: errorMessage(error) });
        return false;
      }
    },
    async saveIfDirty() {
      const { dirty } = get();
      return dirty ? get().save() : true;
    },
    mutateProject(mutator) {
      const { snapshot } = get();
      if (!snapshot) return;
      const project = mutator(snapshot.project);
      if (project === snapshot.project) return;
      set({
        snapshot: { ...snapshot, project },
        dirty: true,
        notice: null,
        error: null,
      });
      scheduleValidation(get);
    },
    getScreens() {
      return get().snapshot?.screens ?? get().screens;
    },
    setScreens(screens) {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      const next = screens === null ? null : cloneScreens(screens);
      set({
        screens: next,
        snapshot: { ...snapshot, screens: next },
        dirty: true,
        notice: null,
        error: null,
      });
      scheduleValidation(get);
    },
    patchScreens(patch) {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      const next = patchScreensData(snapshot.screens ?? get().screens ?? null, patch);
      set({
        screens: next,
        snapshot: { ...snapshot, screens: next },
        dirty: true,
        notice: null,
        error: null,
      });
      scheduleValidation(get);
    },
    updateScreens(screens) {
      get().setScreens(screens);
    },
    async validateNow() {
      const { snapshot, api } = get();
      if (!snapshot) return;
      if (validateTimer) {
        clearTimeout(validateTimer);
        validateTimer = null;
      }
      try {
        const report = await api.validateProject({
          project: snapshot.project,
          theme: snapshot.theme,
          screens: snapshot.screens,
        });
        const current = get().snapshot;
        if (
          !current ||
          current.project !== snapshot.project ||
          current.screens !== snapshot.screens
        ) {
          return;
        }
        set({
          snapshot: {
            ...current,
            issues: [
              ...report.issues,
              ...report.theme_issues,
              ...(report.screens_issues ?? []),
            ],
          },
        });
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },
    addScene() {
      const { snapshot } = get();
      if (!snapshot) return "";
      const scene = createScene(snapshot.project);
      set({
        snapshot: {
          ...snapshot,
          project: {
            ...snapshot.project,
            scenes: { ...snapshot.project.scenes, [scene.id]: scene },
          },
        },
        sceneId: scene.id,
        dirty: true,
        notice: null,
      });
      scheduleValidation(get);
      return scene.id;
    },
    deleteScene(sceneId) {
      const { snapshot } = get();
      if (!snapshot) return;
      if (sceneId === snapshot.project.meta.start_scene) {
        set({ error: t("error.chooseStart") });
        return;
      }
      const project = removeScene(snapshot.project, sceneId);
      if (!project) {
        set({ error: t("error.needScene") });
        return;
      }
      const nextScene = Object.keys(project.scenes)[0] ?? null;
      set({
        snapshot: { ...snapshot, project },
        sceneId: get().sceneId === sceneId ? nextScene : get().sceneId,
        dirty: true,
        notice: null,
      });
      scheduleValidation(get);
    },
    renameScene(sceneId, title) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => ({ ...scene, title })),
      );
    },
    setStartScene(sceneId) {
      get().mutateProject((project) => ({
        ...project,
        meta: { ...project.meta, start_scene: sceneId },
      }));
    },
    addStep(sceneId, type) {
      const { snapshot } = get();
      if (!snapshot) return;
      const scene = snapshot.project.scenes[sceneId];
      if (!scene) return;
      const step = createStep(type, snapshot.project, scene);
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => ({
          ...scene,
          steps: [...scene.steps, step],
        })),
      );
    },
    updateStep(sceneId, index, step) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => ({
          ...scene,
          steps: scene.steps.map((current, currentIndex) =>
            currentIndex === index ? step : current,
          ),
        })),
      );
    },
    removeStep(sceneId, index) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => ({
          ...scene,
          steps: scene.steps.filter((_, currentIndex) => currentIndex !== index),
        })),
      );
    },
    duplicateAt(sceneId, index) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => duplicateStep(scene, index)),
      );
    },
    moveStepAt(sceneId, index, delta) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => moveStep(scene, index, delta)),
      );
    },
    reorderStep(sceneId, from, to) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => reorderStep(scene, from, to)),
      );
    },
    setExit(sceneId, exit) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => ({ ...scene, exit })),
      );
    },
    addVariable(variable) {
      const { snapshot } = get();
      if (!snapshot || !isValidVariableId(variable.id)) return false;
      if (snapshot.project.meta.variables.some((item) => item.id === variable.id)) {
        return false;
      }
      get().mutateProject((project) => ({
        ...project,
        meta: {
          ...project.meta,
          variables: [...project.meta.variables, variable],
        },
      }));
      return true;
    },
    renameVariable(from, to) {
      const { snapshot } = get();
      if (
        !snapshot ||
        !isValidVariableId(to) ||
        from === to ||
        snapshot.project.meta.variables.some((item) => item.id === to)
      ) {
        return false;
      }
      get().mutateProject((project) => withRenamedVariable(project, from, to));
      return true;
    },
    retypeVariable(id, kind) {
      get().mutateProject((project) => ({
        ...project,
        meta: {
          ...project.meta,
          variables: project.meta.variables.map((variable) =>
            variable.id === id
              ? { ...variable, kind, default: variableDefault(kind) }
              : variable,
          ),
        },
      }));
    },
    deleteVariable(id) {
      get().mutateProject((project) => ({
        ...project,
        meta: {
          ...project.meta,
          variables: project.meta.variables.filter((variable) => variable.id !== id),
        },
      }));
    },
    reorderVariables(from, to) {
      get().mutateProject((project) => ({
        ...project,
        meta: {
          ...project.meta,
          variables: reorderItems(project.meta.variables, from, to),
        },
      }));
    },
    setVariableDefault(id, value) {
      get().mutateProject((project) => ({
        ...project,
        meta: {
          ...project.meta,
          variables: project.meta.variables.map((variable) =>
            variable.id === id ? { ...variable, default: value } : variable,
          ),
        },
      }));
    },
    updateTheme(theme) {
      const { snapshot } = get();
      if (!snapshot) return;
      set({
        snapshot: { ...snapshot, theme },
        dirty: true,
        notice: null,
        error: null,
      });
      scheduleValidation(get);
    },
    async startPreview() {
      const { snapshot, sceneId } = get();
      if (!snapshot) return;
      const saved = await get().saveIfDirty();
      if (!saved) return;
      const scene = sceneId ?? snapshot.project.meta.start_scene;
      try {
        const info = await get().api.previewStart({ start_scene: scene });
        if (info.mock) {
          set({
            preview: info,
            previewEnded: false,
            previewError: null,
            runtimeIssues: [],
          });
        }
      } catch (error) {
        set({ error: errorMessage(error) });
      }
    },
    closePreview() {
      set({ preview: null, previewEnded: false, previewError: null });
    },
    previewStuck(scene) {
      const issue: Issue = {
        severity: "error",
        kind: "cycle",
        scene,
        step: null,
        field: "runtime",
        message: t("error.stuck", { scene }),
      };
      set((state) => ({ runtimeIssues: [...state.runtimeIssues, issue] }));
    },
    previewFailed(message) {
      set((state) => ({
        previewError: message,
        error: state.preview ? state.error : t("error.previewFailed", { message }),
      }));
    },
    previewWarning(message) {
      const issue: Issue = {
        severity: "warning",
        kind: "missing_asset",
        scene: null,
        step: null,
        field: "runtime",
        message,
      };
      set((state) => ({ runtimeIssues: [...state.runtimeIssues, issue] }));
    },
    markPreviewEnded() {
      set({ previewEnded: true });
    },
    selectScene(id) {
      set({ sceneId: id });
    },
    openSceneInEditor(id) {
      set({ tab: "scenes", sceneView: "editor", sceneId: id });
    },
    showSceneOnGraph(id) {
      const seq = (get().graphFocus?.seq ?? 0) + 1;
      set({
        tab: "scenes",
        sceneView: "graph",
        sceneId: id,
        graphFocus: { sceneId: id, seq },
      });
    },
    setTab(tab) {
      set({ tab });
    },
    setSceneView(view) {
      set({ sceneView: view });
    },
    focusIssue(issue) {
      if (issue.kind.startsWith("screens_")) {
        // TODO(screens-content): focus the Content form once the Screens
        // workspace lands; for now clicking a screens issue is a no-op.
        return;
      }
      if (issue.kind.startsWith("theme_")) {
        set({ tab: "theme" });
        return;
      }
      if (issue.scene) {
        set({
          tab: "scenes",
          sceneView: "editor",
          sceneId: issue.scene,
          requestedStep:
            issue.step == null ? null : { sceneId: issue.scene, step: issue.step },
          requestedField: issue.field || null,
        });
        return;
      }
      set({ tab: "scenes", sceneView: "editor", requestedField: issue.field || null });
    },
    clearRequestedStep() {
      set({ requestedStep: null });
    },
    clearRequestedField() {
      set({ requestedField: null });
    },
    setRuntimeIssues(issues) {
      set({ runtimeIssues: issues });
    },
    addIssues(issues) {
      const { snapshot } = get();
      if (!snapshot || issues.length === 0) return;
      const key = (issue: Issue) =>
        [
          issue.severity,
          issue.kind,
          issue.scene ?? "",
          issue.step ?? "",
          issue.field,
          issue.message,
        ].join("|");
      const seen = new Set(snapshot.issues.map(key));
      const added = issues.filter((issue) => {
        const id = key(issue);
        if (seen.has(id)) return false;
        seen.add(id);
        return true;
      });
      if (added.length > 0) {
        set({ snapshot: { ...snapshot, issues: [...snapshot.issues, ...added] } });
      }
    },
    clearNotices() {
      set({ error: null, notice: null });
    },
  }));
}
