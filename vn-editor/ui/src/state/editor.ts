import { create } from "zustand";
import { errorMessage, previewErrorInfo, type PreviewErrorSource } from "../errors";
import {
  isValidVariableId,
  variableDefault,
  withRenamedVariable,
} from "../project/variables";
import { t } from "../i18n";
import { History, slicesEqual, type SnapshotSlices } from "./history";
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
import { cloneScreens, emptyScreens, patchScreensData } from "../project/screens";
import * as screensEdit from "../project/screensEdit";
import type { CreditBlock } from "../gen/CreditBlock";
import type { CreditSection } from "../gen/CreditSection";
import type { HelpRow } from "../gen/HelpRow";
import type { HelpSection } from "../gen/HelpSection";
import type { JukeboxTrack } from "../gen/JukeboxTrack";
import type { Achievement } from "../gen/Achievement";
import type { SplashEntry } from "../gen/SplashEntry";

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
  canUndo: boolean;
  canRedo: boolean;
  /// Incremented when undo/redo/open replaces snapshots so mirrored local
  /// form state can resync deterministically.
  historyRevision: number;
  saving: boolean;
  /// Set by a blocking modal (e.g. the recovery prompt): disables editing history.
  editingBlocked: boolean;
  error: string | null;
  errorProblems: boolean;
  errorPreviewSource: PreviewErrorSource | null;
  notice: string | null;
  tab: Tab;
  sceneView: SceneView;
  sceneId: string | null;
  /// Incremented when the graph must centre the selected node (scene editor →
  /// "Show on graph"); the view consumes it once.
  graphFocus: { sceneId: string; seq: number } | null;
  requestedStep: { sceneId: string; step: number } | null;
  requestedField: string | null;
  /// Field path in screens.json requested by a Problems click (Content form).
  requestedScreensField: string | null;
  /// Theme field path requested by a Problems click (Design form).
  requestedThemeField: string | null;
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
  undo(): void;
  redo(): void;
  setEditingBlocked(blocked: boolean): void;
  beginHistoryGroup(): void;
  endHistoryGroup(): void;
  selectScene(id: string): void;
  openSceneInEditor(id: string): void;
  showSceneOnGraph(id: string): void;
  setTab(tab: Tab): void;
  setSceneView(view: SceneView): void;
  focusIssue(issue: Issue): void;
  clearRequestedStep(): void;
  clearRequestedField(): void;
  clearRequestedScreensField(): void;
  clearRequestedThemeField(): void;
  setRuntimeIssues(issues: Issue[]): void;
  addIssues(issues: Issue[]): void;
  clearNotices(): void;
  mutateProject(mutator: (project: Project) => Project): void;
  getScreens(): Screens | null;
  setScreens(screens: Screens | null): void;
  patchScreens(patch: Partial<Screens> | ((screens: Screens) => Screens)): void;
  updateScreens(screens: Screens | null): void;
  addSplashEntry(): void;
  updateSplashEntry(index: number, patch: Partial<SplashEntry>): void;
  removeSplashEntry(index: number): void;
  moveSplashEntry(from: number, to: number): void;
  addHelpSection(): void;
  updateHelpSection(index: number, patch: Partial<HelpSection>): void;
  removeHelpSection(index: number): void;
  moveHelpSection(from: number, to: number): void;
  addHelpRow(sectionIndex: number): void;
  updateHelpRow(sectionIndex: number, rowIndex: number, patch: Partial<HelpRow>): void;
  removeHelpRow(sectionIndex: number, rowIndex: number): void;
  moveHelpRow(sectionIndex: number, from: number, to: number): void;
  addCreditPage(): void;
  updateCreditPage(index: number, patch: Partial<CreditSection>): void;
  removeCreditPage(index: number): void;
  moveCreditPage(from: number, to: number): void;
  addCreditBlock(pageIndex: number): void;
  updateCreditBlock(pageIndex: number, blockIndex: number, patch: Partial<CreditBlock>): void;
  removeCreditBlock(pageIndex: number, blockIndex: number): void;
  moveCreditBlock(pageIndex: number, from: number, to: number): void;
  addJukeboxTrack(): void;
  updateJukeboxTrack(index: number, patch: Partial<JukeboxTrack>): void;
  removeJukeboxTrack(index: number): void;
  moveJukeboxTrack(from: number, to: number): void;
  addAchievement(): void;
  updateAchievement(index: number, patch: Partial<Achievement>): void;
  removeAchievement(index: number): void;
  moveAchievement(from: number, to: number): void;
  renameAchievement(index: number, id: string): boolean;
  moveExtrasOrder(from: number, to: number): void;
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

function clampSceneId(project: Project, current: string | null): string | null {
  if (current && project.scenes[current]) return current;
  if (project.meta.start_scene && project.scenes[project.meta.start_scene]) {
    return project.meta.start_scene;
  }
  return Object.keys(project.scenes)[0] ?? null;
}

export function createEditorStore(api: EditorApi) {
  return create<EditorState>((set, get) => {
    const history = new History();
    let savedBaseline: SnapshotSlices | null = null;
    const sliceOf = (snapshot: ProjectSnapshot): SnapshotSlices => ({
      project: snapshot.project,
      theme: snapshot.theme,
      screens: snapshot.screens,
    });
    const currentSlices = (): SnapshotSlices | null => {
      const snapshot = get().snapshot;
      return snapshot ? sliceOf(snapshot) : null;
    };
    const dirtyFor = (slices: SnapshotSlices): boolean =>
      savedBaseline ? !slicesEqual(slices, savedBaseline) : true;
    const historyFlags = () => ({
      canUndo: history.canUndo(),
      canRedo: history.canRedo(),
    });
    const commit = (next: SnapshotSlices, extra: Partial<EditorState> = {}) => {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      const before = sliceOf(snapshot);
      history.push(before, next, Date.now());
      set({
        snapshot: {
          ...snapshot,
          project: next.project,
          theme: next.theme,
          screens: next.screens,
        },
        screens: next.screens,
        dirty: dirtyFor(next),
        ...historyFlags(),
        notice: null,
        error: null,
        errorProblems: false,
        errorPreviewSource: null,
        ...extra,
      });
      scheduleValidation(get);
    };
    const restore = (next: SnapshotSlices) => {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      set({
        snapshot: {
          ...snapshot,
          project: next.project,
          theme: next.theme,
          screens: next.screens,
        },
        screens: next.screens,
        sceneId: clampSceneId(next.project, get().sceneId),
        requestedStep: null,
        requestedField: null,
        requestedScreensField: null,
        requestedThemeField: null,
        dirty: dirtyFor(next),
        ...historyFlags(),
        historyRevision: get().historyRevision + 1,
        notice: null,
        error: null,
        errorProblems: false,
        errorPreviewSource: null,
      });
      scheduleValidation(get);
    };
    return {
    api,
    snapshot: null,
    screens: null,
    path: null,
    recent: [],
    infoMock: true,
    dirty: false,
    canUndo: false,
    canRedo: false,
    historyRevision: 0,
    saving: false,
    editingBlocked: false,
    error: null,
    errorProblems: false,
    errorPreviewSource: null,
    notice: null,
    tab: "scenes",
    sceneView: "editor",
    sceneId: null,
    graphFocus: null,
    requestedStep: null,
    requestedField: null,
    requestedScreensField: null,
    requestedThemeField: null,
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
        set({ error: errorMessage(error), errorProblems: false, errorPreviewSource: null });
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
        set({ error: errorMessage(error), errorProblems: false, errorPreviewSource: null });
      }
    },
    async openDemo() {
      await get().openPath("demo");
    },
    async openPath(path) {
      set({ saving: true, error: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        const snapshot = await api.projectOpen(path);
        history.reset();
        savedBaseline = sliceOf(snapshot);
        set({
          snapshot,
          screens: snapshot.screens ?? null,
          path,
          dirty: false,
          saving: false,
          ...historyFlags(),
          historyRevision: get().historyRevision + 1,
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
      set({ saving: true, error: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        const snapshot = await api.projectCreate(req);
        history.reset();
        savedBaseline = sliceOf(snapshot);
        set({
          snapshot,
          screens: snapshot.screens ?? null,
          path: req.parent_dir,
          dirty: false,
          saving: false,
          ...historyFlags(),
          historyRevision: get().historyRevision + 1,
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
      history.endGroup();
      const savedSlices = sliceOf(snapshot);
      set({ saving: true, error: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        await api.projectSave({
          project: snapshot.project,
          theme: snapshot.theme,
          screens: snapshot.screens,
        });
        savedBaseline = savedSlices;
        const current = currentSlices();
        set({
          saving: false,
          dirty: current ? dirtyFor(current) : false,
          notice: t("notice.saved"),
        });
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
    undo() {
      if (get().saving || get().editingBlocked) return;
      const previous = history.undo();
      if (previous) restore(previous);
    },
    redo() {
      if (get().saving || get().editingBlocked) return;
      const next = history.redo();
      if (next) restore(next);
    },
    setEditingBlocked(blocked) {
      set({ editingBlocked: blocked });
    },
    beginHistoryGroup() {
      history.beginGroup();
    },
    endHistoryGroup() {
      history.endGroup();
    },
    mutateProject(mutator) {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      const project = mutator(snapshot.project);
      if (project === snapshot.project) return;
      commit({ project, theme: snapshot.theme, screens: snapshot.screens });
    },
    getScreens() {
      return get().snapshot?.screens ?? get().screens;
    },
    setScreens(screens) {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      const next = screens === null ? null : cloneScreens(screens);
      commit({ project: snapshot.project, theme: snapshot.theme, screens: next });
    },
    patchScreens(patch) {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      const next = patchScreensData(snapshot.screens ?? get().screens ?? null, patch);
      commit({ project: snapshot.project, theme: snapshot.theme, screens: next });
    },
    updateScreens(screens) {
      get().setScreens(screens);
    },
    addSplashEntry() {
      get().setScreens(screensEdit.addSplashEntry(get().snapshot?.screens ?? emptyScreens()));
    },
    updateSplashEntry(index, patch) {
      get().setScreens(screensEdit.updateSplashEntry(get().snapshot?.screens ?? emptyScreens(), index, patch));
    },
    removeSplashEntry(index) {
      get().setScreens(screensEdit.removeSplashEntry(get().snapshot?.screens ?? emptyScreens(), index));
    },
    moveSplashEntry(from, to) {
      get().setScreens(screensEdit.moveSplashEntry(get().snapshot?.screens ?? emptyScreens(), from, to));
    },
    addHelpSection() {
      get().setScreens(screensEdit.addHelpSection(get().snapshot?.screens ?? emptyScreens()));
    },
    updateHelpSection(index, patch) {
      get().setScreens(screensEdit.updateHelpSection(get().snapshot?.screens ?? emptyScreens(), index, patch));
    },
    removeHelpSection(index) {
      get().setScreens(screensEdit.removeHelpSection(get().snapshot?.screens ?? emptyScreens(), index));
    },
    moveHelpSection(from, to) {
      get().setScreens(screensEdit.moveHelpSection(get().snapshot?.screens ?? emptyScreens(), from, to));
    },
    addHelpRow(sectionIndex) {
      get().setScreens(screensEdit.addHelpRow(get().snapshot?.screens ?? emptyScreens(), sectionIndex));
    },
    updateHelpRow(sectionIndex, rowIndex, patch) {
      get().setScreens(screensEdit.updateHelpRow(get().snapshot?.screens ?? emptyScreens(), sectionIndex, rowIndex, patch));
    },
    removeHelpRow(sectionIndex, rowIndex) {
      get().setScreens(screensEdit.removeHelpRow(get().snapshot?.screens ?? emptyScreens(), sectionIndex, rowIndex));
    },
    moveHelpRow(sectionIndex, from, to) {
      get().setScreens(screensEdit.moveHelpRow(get().snapshot?.screens ?? emptyScreens(), sectionIndex, from, to));
    },
    addCreditPage() {
      get().setScreens(screensEdit.addCreditPage(get().snapshot?.screens ?? emptyScreens()));
    },
    updateCreditPage(index, patch) {
      get().setScreens(screensEdit.updateCreditPage(get().snapshot?.screens ?? emptyScreens(), index, patch));
    },
    removeCreditPage(index) {
      get().setScreens(screensEdit.removeCreditPage(get().snapshot?.screens ?? emptyScreens(), index));
    },
    moveCreditPage(from, to) {
      get().setScreens(screensEdit.moveCreditPage(get().snapshot?.screens ?? emptyScreens(), from, to));
    },
    addCreditBlock(pageIndex) {
      get().setScreens(screensEdit.addCreditBlock(get().snapshot?.screens ?? emptyScreens(), pageIndex));
    },
    updateCreditBlock(pageIndex, blockIndex, patch) {
      get().setScreens(screensEdit.updateCreditBlock(get().snapshot?.screens ?? emptyScreens(), pageIndex, blockIndex, patch));
    },
    removeCreditBlock(pageIndex, blockIndex) {
      get().setScreens(screensEdit.removeCreditBlock(get().snapshot?.screens ?? emptyScreens(), pageIndex, blockIndex));
    },
    moveCreditBlock(pageIndex, from, to) {
      get().setScreens(screensEdit.moveCreditBlock(get().snapshot?.screens ?? emptyScreens(), pageIndex, from, to));
    },
    addJukeboxTrack() {
      get().setScreens(screensEdit.addJukeboxTrack(get().snapshot?.screens ?? emptyScreens()));
    },
    updateJukeboxTrack(index, patch) {
      get().setScreens(screensEdit.updateJukeboxTrack(get().snapshot?.screens ?? emptyScreens(), index, patch));
    },
    removeJukeboxTrack(index) {
      get().setScreens(screensEdit.removeJukeboxTrack(get().snapshot?.screens ?? emptyScreens(), index));
    },
    moveJukeboxTrack(from, to) {
      get().setScreens(screensEdit.moveJukeboxTrack(get().snapshot?.screens ?? emptyScreens(), from, to));
    },
    addAchievement() {
      get().setScreens(screensEdit.addAchievement(get().snapshot?.screens ?? emptyScreens()));
    },
    updateAchievement(index, patch) {
      get().setScreens(screensEdit.updateAchievement(get().snapshot?.screens ?? emptyScreens(), index, patch));
    },
    removeAchievement(index) {
      get().setScreens(screensEdit.removeAchievement(get().snapshot?.screens ?? emptyScreens(), index));
    },
    moveAchievement(from, to) {
      get().setScreens(screensEdit.moveAchievement(get().snapshot?.screens ?? emptyScreens(), from, to));
    },
    renameAchievement(index, id) {
      const current = get().snapshot?.screens ?? emptyScreens();
      const result = screensEdit.renameAchievement(current, index, id);
      if (result.error) {
        set({
          error: t(`screens.idError.${result.error}` as Parameters<typeof t>[0]),
          errorProblems: false,
          errorPreviewSource: null,
          notice: null,
        });
        return false;
      }
      set({ error: null, errorProblems: false, errorPreviewSource: null, notice: null });
      get().setScreens(result.screens);
      return true;
    },
    moveExtrasOrder(from, to) {
      get().setScreens(screensEdit.moveExtrasOrder(get().snapshot?.screens ?? emptyScreens(), from, to));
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
          current.theme !== snapshot.theme ||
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
        set({ error: errorMessage(error), errorProblems: false, errorPreviewSource: null });
      }
    },
    addScene() {
      const snapshot = get().snapshot;
      if (!snapshot) return "";
      const scene = createScene(snapshot.project);
      const project = {
        ...snapshot.project,
        scenes: { ...snapshot.project.scenes, [scene.id]: scene },
      };
      commit(
        { project, theme: snapshot.theme, screens: snapshot.screens },
        { sceneId: scene.id },
      );
      return scene.id;
    },
    deleteScene(sceneId) {
      const snapshot = get().snapshot;
      if (!snapshot) return;
      if (sceneId === snapshot.project.meta.start_scene) {
        set({ error: t("error.chooseStart"), errorProblems: false, errorPreviewSource: null });
        return;
      }
      const project = removeScene(snapshot.project, sceneId);
      if (!project) {
        set({ error: t("error.needScene"), errorProblems: false, errorPreviewSource: null });
        return;
      }
      const nextScene = Object.keys(project.scenes)[0] ?? null;
      commit(
        { project, theme: snapshot.theme, screens: snapshot.screens },
        { sceneId: get().sceneId === sceneId ? nextScene : get().sceneId },
      );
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
      const snapshot = get().snapshot;
      if (!snapshot) return;
      commit({ project: snapshot.project, theme, screens: snapshot.screens });
    },
    async startPreview() {
      const { snapshot, sceneId } = get();
      if (!snapshot) return;
      const scene = sceneId ?? snapshot.project.meta.start_scene;
      try {
        const info = await get().api.previewStart({
          start_scene: scene,
          project_json: JSON.stringify(snapshot.project),
          theme_json: JSON.stringify(snapshot.theme),
          screens_json: JSON.stringify(snapshot.screens),
        });
        if (info.mock) {
          set({
            preview: info,
            previewEnded: false,
            previewError: null,
            runtimeIssues: [],
            error: null,
            errorProblems: false,
            errorPreviewSource: null,
          });
        }
      } catch (error) {
        const info = previewErrorInfo(error);
        set({
          error: info.message,
          errorProblems: info.openProblems,
          errorPreviewSource: info.openProblems ? info.source : null,
        });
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
        set({
          tab: "theme",
          requestedScreensField: issue.field || null,
          requestedThemeField: null,
        });
        return;
      }
      if (issue.kind.startsWith("theme_")) {
        set({
          tab: "theme",
          requestedThemeField: issue.field || null,
          requestedScreensField: null,
        });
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
    clearRequestedScreensField() {
      set({ requestedScreensField: null });
    },
    clearRequestedThemeField() {
      set({ requestedThemeField: null });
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
      set({ error: null, errorProblems: false, errorPreviewSource: null, notice: null });
    },
    };
  });
}
