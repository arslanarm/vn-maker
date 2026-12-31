import { keepSceneOrder } from "../scene/sceneListOrder";
import { create } from "zustand";
import { withControlSounds } from "../theme/controlSounds";
import { errorMessage, previewErrorInfo, type PreviewErrorSource } from "../errors";
import { rewriteAssetReferences } from "../project/references";
import {
  isValidVariableId,
  variableDefault,
  withRenamedVariable,
} from "../variables/variables";
import { getLocale, t, tp, type MessageKey } from "../i18n";
import { apiErrorFields, textErrorFields, type StoreErrorSource } from "./storeError";
import { History, slicesEqual, type SnapshotSlices } from "./history";
import { assetFingerprints, assetsChanged } from "../api/asset-fingerprint";
import type { Issue } from "../gen/Issue";
import type { StylePreset } from "../gen/StylePreset";
import {
  completedSteps,
  sameProgress,
  styleFloorAfterApply,
  withAction,
} from "../tutorial/detection";
import {
  tutorialApi,
  type TutorialInfo,
  type TutorialStepId,
  type TutorialStyleFloor,
} from "../tutorial/types";
import type {
  EditorApi,
  NewProjectRequest,
  PreviewInfo,
  ProjectSnapshot,
  RecentProject,
  RecoverySlices,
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
import { askSave, confirmBroken } from "../confirm";
import { leaveStage } from "../visual/stageLeave";
import { playStart } from "../scene/moments";
import { playerLeadIn } from "../scene/leadIn";
import type { CreditsSelection, HelpRowSelection } from "../scene/helpRow";
import { playerLeadInVersion } from "../visual/playerLeadInSupport";
import { getSceneExitSelected, getSceneStepIndex } from "../v2/stage";

export type Tab = "scenes" | "map" | "project" | "library" | "theme" | "problems" | "export";
export type SceneView = "editor" | "graph";
export type NoticeTone = "info" | "error";

export const RECOVERY_FIRST_DELAY_MS = 2000;
/** A crash takes the edits since the last copy with it, so not much longer. */
export const RECOVERY_INTERVAL_MS = 2000;
/** The copy of a big project (hundreds of scenes) takes long enough to feel.
 * Then copies are rarer, `RECOVERY_REST` times as long as the last one took,
 * and wait for a pause in the edits. Neither lasts longer than
 * `RECOVERY_LONGEST_WAIT_MS`. */
export const RECOVERY_SLOW_MS = 60;
export const RECOVERY_REST = 30;
export const RECOVERY_PAUSE_MS = 500;
export const RECOVERY_LONGEST_WAIT_MS = 10000;
/** A second press of the cross within this time closes the window without the edits. */
export const CLOSE_AGAIN_MS = 10_000;

export interface RecoveryPromptState {
  savedAtMs: number;
  projectTitle: string;
  snapshot: RecoverySlices;
  diskChanged: boolean;
  otherInstanceAlive: boolean;
  otherInstanceId: string | null;
  otherPid: number | null;
  /** The number of a copy set aside; null: the usual copy. */
  aside: number | null;
  /** There are older copies set aside; when the newest of them was written. */
  earlierMs: number | null;
  /** It could not be set aside, so the saved version was not opened. */
  notKept: boolean;
}

export interface EditorState {
  api: EditorApi;
  snapshot: ProjectSnapshot | null;
  /// Plain-data screens.json slice (mirrored in snapshot.screens); patching it
  /// never mutates existing objects/arrays so undo snapshots stay valid.
  screens: Screens | null;
  path: string | null;
  recent: RecentProject[];
  infoMock: boolean;
  /** The system's language the app reported (QA D5); null in the browser. */
  osLocale: string | null;
  dirty: boolean;
  canUndo: boolean;
  canRedo: boolean;
  /// Incremented when undo/redo/open replaces snapshots so mirrored local
  /// form state can resync deterministically.
  historyRevision: number;
  /// Editor-only visual-edit overlay toggle (preview selection); view state, not history.
  visualEditMode: boolean;
  /// Selected visual element id in the preview; view state, not history.
  visualSelectedId: string | null;
  /// Help row being edited (section + row); view state only, never project data.
  visualHelpRow: HelpRowSelection | null;
  /// The help tab clicked in the preview while the tabs element is selected.
  visualHelpTab: number;
  /// The credits part/entry edited in the Extras credits inspector (view state).
  visualCredits: CreditsSelection | null;
  /// The splash entry shown in the splash preview and edited by its inspector.
  visualSplashEntry: number;
  /// The Settings tab shown in the preview and edited by the tabs inspector.
  visualOptionsTab: number;
  /// The selected element's move fields and the «Sticks to» cell it sits at
  /// when no anchor is saved (computed from the preview; never written).
  visualSelectedPlace: { fields: string[]; anchor: string } | null;
  /// Non-null while the crash-recovery Restore/Discard prompt blocks editing.
  recoveryPrompt: RecoveryPromptState | null;
  /// The page is here again after a crash; `restored`: with its unsaved changes.
  windowRestarted: { restored: boolean } | null;
  saving: boolean;
  /// Set by a blocking modal (e.g. the recovery prompt): disables editing history.
  editingBlocked: boolean;
  error: string | null;
  /// Source of `error`, rendered by the banner in the current locale (en↔ru re-render).
  errorSource: StoreErrorSource | null;
  errorProblems: boolean;
  errorPreviewSource: PreviewErrorSource | null;
  notice: string | null;
  noticeKey: MessageKey | null;
  /// An "info" notice closes by itself and lets clicks through; an "error"
  /// notice stays until it is closed (#xxy9c2rp).
  noticeTone: NoticeTone;
  /** Too big for a recovery copy (the limit in MiB): said once each time the
   * project is opened. */
  recoveryTooBig: { mib: string } | null;
  /// Successful saves so far: the status bar's "Saved" highlight follows it
  /// (a save shows no banner, #xxy9c2rp).
  saveCount: number;
  tab: Tab;
  sceneView: SceneView;
  sceneId: string | null;
  /// Incremented when the graph must centre the selected node (scene editor →
  /// "Show on map"); the view consumes it once.
  graphFocus: { sceneId: string; seq: number } | null;
  /** The scene whose name field is to open: on its card on the Map, or the
   * title field of the Scene screen. */
  namingScene: string | null;
  requestedStep: { sceneId: string; step: number } | null;
  requestedField: string | null;
  /// Field path in screens.json requested by a Problems click (Content form).
  requestedScreensField: string | null;
  /// Theme field path requested by a Problems click (Design form).
  requestedThemeField: string | null;
  requestedAsset?: string | null;
  /// With `requestedAsset`: the Library list to show it in ("no_licence" = the
  /// "No licence (N)" chip on, #34vvptaa); consumed with `requestedAsset`.
  requestedLibraryFilter?: string | null;
  /// Pictures to show selected in the Library ("Show in Library" after a
  /// style, #w3djrmeg); the Library consumes it once.
  requestedAssets?: string[] | null;
  /// The pictures the old look left when a style was applied in the project
  /// at `path` (#w3djrmeg). The note counts them again from the project.
  styleLeft?: { path: string | null; pictures: string[] } | null;
  /// The style last applied in the project at `path`, this session: the files
  /// it brought are its, not the artist's (#cy9e4fyb).
  styleWorn?: { path: string | null; preset: StylePreset } | null;
  requestedExportTarget?: string | null;
  requestedProjectField?: string | null;
  requestedThemeReset?: boolean;
  requestedThemeWorkspace: "design" | "content" | "styles" | null;
  requestedPreviewScreen: string | null;
  tutorialInfo: TutorialInfo | null;
  tutorialPanelOpen: boolean;
  runtimeIssues: Issue[];
  preview: PreviewInfo | null;
  previewEnded: boolean;
  previewError: unknown | null;
  loadRecent(): Promise<void>;
  refreshAssets(): Promise<void>;
  openDemo(): Promise<void>;
  openPath(path: string): Promise<void>;
  /** Goes up with every project opened or left; what belongs to the project
   * outside this store goes with it (`projectReset.ts`). */
  openings: number;
  /** The start screen comes up with the form of a new project open. */
  startsNew: boolean;
  /** Leave the project for the start screen; asks about unsaved edits first.
   * Whether it was left. */
  leaveToStart(newProject?: boolean): Promise<boolean>;
  /** The window is being closed: unsaved edits are asked about. True: close it. */
  closeWindow(): Promise<boolean>;
  create(req: NewProjectRequest): Promise<void>;
  save(): Promise<boolean>;
  saveIfDirty(): Promise<boolean>;
  undo(): void;
  redo(): void;
  setEditingBlocked(blocked: boolean): void;
  setVisualEditMode(active: boolean): void;
  setVisualSelectedId(id: string | null): void;
  setVisualHelpRow(selection: HelpRowSelection | null): void;
  setVisualHelpTab(tab: number): void;
  setVisualCredits(selection: CreditsSelection | null): void;
  setVisualSplashEntry(entry: number): void;
  setVisualOptionsTab(tab: number): void;
  setVisualSelectedPlace(place: { fields: string[]; anchor: string } | null): void;
  beginHistoryGroup(): void;
  endHistoryGroup(): void;
  /** A window whose choices are seen at once opens; see `History.beginTrial`. */
  beginTrial(): void;
  /** It closed: what was chosen stays. */
  endTrial(): void;
  /** It was cancelled: the project, Undo, Redo and the unsaved mark are as
   * they were when it opened. It can go on until `endTrial`. */
  cancelTrial(): void;
  /** Grows with every such window opened and with every one cancelled. */
  trials: number;
  trialsCancelled: number;
  /** The next change of the same value joins the last Undo step. */
  joinNextEdit(): void;
  flushRecovery(): Promise<void>;
  restoreRecovery(): void;
  /** The project goes on as it is saved. */
  closeRecoveryPrompt(): void;
  /** After a crash of the page: opens the project it had, with its edits. */
  reopenAfterRestart(): Promise<void>;
  /** The copy goes, and the next of those set aside is offered. */
  discardRecovery(): Promise<void>;
  /** The saved version is opened; the copy is kept and offered next time. */
  setRecoveryAside(): Promise<void>;
  /** Writes the unsaved edits down now. True: they are in the copy, or there are none. */
  keepCopy(): Promise<boolean>;
  /** The editor broke here: leaves the project with its copy, or asks when there is none. */
  leaveBroken(): Promise<boolean>;
  /** The same for the editor's window. */
  closeBroken(): Promise<void>;
  /** The cross was pressed, no question can be shown and the edits are nowhere
   * but here: said until the second press, for `CLOSE_AGAIN_MS`. */
  closeWarning: boolean;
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
  /** Project → Credits and licences: the credits file text (undoable). */
  setCreditsText(text: string): void;
  applyAssetRename(from: string, to: string): Promise<number>;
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
  /** Makes a scene and asks for its name (`namingScene`). `place` is where the
   * Map puts it; `keep` goes into the same edit, as in the two below. */
  addScene(place?: { x: number; y: number }, keep?: (project: Project) => Project): string;
  deleteScene(sceneId: string, keep?: (project: Project) => Project): void;
  renameScene(sceneId: string, title: string): void;
  setStartScene(sceneId: string, keep?: (project: Project) => Project): void;
  nameScene(sceneId: string | null): void;
  addStep(sceneId: string, type: StepType): void;
  insertStep(sceneId: string, index: number, type: StepType | "caption"): void;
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
  setVariableName(id: string, name: string | null): void;
  updateTheme(theme: Theme): void;
  refreshTutorial(): Promise<void>;
  startTutorial(): Promise<void>;
  resetTutorial(): Promise<void>;
  openExample(): Promise<void>;
  syncTutorialProgress(completed: TutorialStepId[], styleFloor: TutorialStyleFloor): Promise<void>;
  recordTutorialAction(step: TutorialStepId): Promise<void>;
  recordTutorialStyle(beforeTheme: Theme, afterTheme: Theme): Promise<void>;
  setTutorialPanelOpen(open: boolean): void;
  requestThemeView(req: { workspace?: "design" | "content" | "styles"; previewScreen?: string }): void;
  clearThemeViewRequest(): void;
  focusTutorialStep(sceneId: string, stepId: string, field?: string | null): void;
  startPreview(): Promise<void>;
  closePreview(): void;
  previewStuck(scene: string): void;
  previewFailed(error: unknown): void;
  previewWarning(warning: string | { message: string; code?: string; assetPath?: string; asset_path?: string }): void;
  markPreviewEnded(): void;
}

let validateTimer: ReturnType<typeof setTimeout> | null = null;

/** The tutorial checklist stays folded or open per project (F25). */
const TUTORIAL_FOLD_KEY = "vn-tutorial-open:";
function tutorialFoldFor(path: string | null | undefined): boolean | null {
  if (!path || typeof localStorage === "undefined") return null;
  const value = localStorage.getItem(TUTORIAL_FOLD_KEY + path);
  return value === "1" ? true : value === "0" ? false : null;
}
function rememberTutorialFold(path: string | null | undefined, open: boolean) {
  if (!path || typeof localStorage === "undefined") return;
  try { localStorage.setItem(TUTORIAL_FOLD_KEY + path, open ? "1" : "0"); } catch { /* full storage: the fold is not kept */ }
}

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
    let trialStart: SnapshotSlices | null = null;
    const sliceOf = (snapshot: ProjectSnapshot): SnapshotSlices => ({
      project: snapshot.project,
      theme: snapshot.theme,
      screens: snapshot.screens,
      credits: snapshot.credits ?? { file: "CREDITS.md", text: "" },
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
    const isEditingBlocked = () =>
      get().recoveryPrompt !== null || get().editingBlocked;
    const commit = (edit: SnapshotSlices, extra: Partial<EditorState> = {}) => {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
      const before = sliceOf(snapshot);
      // Most edits pass only project/theme/screens: they keep the credits text.
      const next: SnapshotSlices = { ...edit, project: keepSceneOrder(before.project, edit.project), credits: edit.credits === undefined ? before.credits : edit.credits };
      history.push(before, next, Date.now());
      set({
        snapshot: {
          ...snapshot,
          project: next.project,
          theme: next.theme,
          screens: next.screens,
          credits: next.credits ?? null,
        },
        screens: next.screens,
        dirty: dirtyFor(next),
        ...historyFlags(),
        notice: null,
        error: null,
        errorSource: null,
        errorProblems: false,
        errorPreviewSource: null,
        ...extra,
      });
      scheduleValidation(get);
      syncRecoveryAfterEdit();
    };
    const restore = (next: SnapshotSlices) => {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
      set({
        snapshot: {
          ...snapshot,
          project: next.project,
          theme: next.theme,
          screens: next.screens,
          ...(next.credits === undefined ? {} : { credits: next.credits }),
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
        errorSource: null,
        errorProblems: false,
        errorPreviewSource: null,
      });
      scheduleValidation(get);
      syncRecoveryAfterEdit();
    };
    let recoveryTimer: ReturnType<typeof setTimeout> | null = null;
    let recoveryWritten: SnapshotSlices | null = null;
    let recoveryInFlight: Promise<void> | null = null;
    let recoveryNoticeShown = false;
    let tooBigTold = false;
    let recoveryFailed = false;
    let recoveryNeedsEditAfterFailure = false;
    let recoveryTook = 0;
    let lastEditAt = 0;
    let recoveryDueAt: number | null = null;
    /** The copy set aside that is being edited again: it goes with a save. */
    let restoredAside: number | null = null;
    let projectGeneration = 0;
    /** Known once the example has been opened. */
    let examplePath: string | null = null;
    let restarting: { restored: boolean } | null = null;
    const refsEqual = (a: SnapshotSlices, b: SnapshotSlices) =>
      a.project === b.project && a.theme === b.theme && a.screens === b.screens && a.credits?.text === b.credits?.text;
    const clearRecoveryTimer = () => {
      if (recoveryTimer) {
        clearTimeout(recoveryTimer);
        recoveryTimer = null;
      }
    };
    const resetRecoveryTracking = () => {
      clearRecoveryTimer();
      recoveryWritten = null;
      recoveryInFlight = null;
      recoveryFailed = false;
      recoveryNeedsEditAfterFailure = false;
      recoveryTook = 0;
      recoveryDueAt = null;
    };
    const scheduleRecovery = (delayMs: number) => {
      clearRecoveryTimer();
      recoveryTimer = setTimeout(() => {
        recoveryTimer = null;
        void recoveryTick();
      }, delayMs);
    };
    async function performRecoveryWrite(): Promise<void> {
      const state = get();
      if (closing || !state.snapshot || !state.dirty || state.recoveryPrompt || state.saving) return;
      if (recoveryInFlight) {
        await recoveryInFlight;
        return;
      }
      const slices = sliceOf(state.snapshot);
      if (recoveryWritten && refsEqual(recoveryWritten, slices)) return;
      if (recoveryFailed && recoveryNeedsEditAfterFailure) return;
      const request: RecoverySlices = {
        project: slices.project,
        theme: slices.theme,
        screens: slices.screens,
        ...(slices.credits && slices.credits.text !== savedBaseline?.credits?.text ? { credits: slices.credits } : {}),
      };
      const write = (async () => {
        try {
          const started = Date.now();
          await state.api.recoveryWrite(request);
          recoveryTook = Date.now() - started;
          recoveryWritten = slices;
          recoveryFailed = false;
          recoveryNeedsEditAfterFailure = false;
        } catch (error) {
          recoveryFailed = true;
          recoveryNeedsEditAfterFailure = true;
          const { code, params } = (error ?? {}) as { code?: string; params?: Record<string, string> };
          if (code === "recovery.too_large") {
            if (!tooBigTold) set({ recoveryTooBig: { mib: params?.mib ?? "" } });
            tooBigTold = true;
          } else if (!recoveryNoticeShown) {
            recoveryNoticeShown = true;
            set({ notice: errorMessage(error), noticeKey: null, noticeTone: "error" });
          }
        }
      })();
      recoveryInFlight = write;
      await write;
      recoveryInFlight = null;
    }
    async function recoveryTick(): Promise<void> {
      const state = get();
      if (!state.snapshot || !state.dirty || state.recoveryPrompt) return;
      if (state.saving) {
        scheduleRecovery(1000);
        return;
      }
      const now = Date.now();
      recoveryDueAt ??= now;
      if (recoveryTook > RECOVERY_SLOW_MS && now - lastEditAt < RECOVERY_PAUSE_MS && now - recoveryDueAt < RECOVERY_LONGEST_WAIT_MS) {
        scheduleRecovery(RECOVERY_PAUSE_MS);
        return;
      }
      recoveryDueAt = null;
      await performRecoveryWrite();
      const after = get();
      if (after.snapshot && after.dirty && !after.recoveryPrompt) {
        scheduleRecovery(Math.min(RECOVERY_LONGEST_WAIT_MS, Math.max(RECOVERY_INTERVAL_MS, recoveryTook * RECOVERY_REST)));
      }
    }
    const syncRecoveryAfterEdit = () => {
      const state = get();
      if (!state.snapshot || state.recoveryPrompt) return;
      if (!state.dirty) {
        resetRecoveryTracking();
        void state.api.recoveryClear().catch(() => undefined);
        return;
      }
      recoveryNeedsEditAfterFailure = false;
      lastEditAt = Date.now();
      if (!recoveryTimer) scheduleRecovery(RECOVERY_FIRST_DELAY_MS);
    };
    const clearRecoveryCopy = async () => {
      resetRecoveryTracking();
      try {
        await get().api.recoveryClear();
      } catch {
        /* cleanup is best-effort */
      }
    };
    async function checkRecoveryOnOpen(generation: number): Promise<void> {
      let result;
      try {
        result = await get().api.recoveryRead();
      } catch {
        if (generation === projectGeneration) set({ editingBlocked: false });
        return;
      }
      if (generation !== projectGeneration) return;
      const state = get();
      if (!state.snapshot) {
        set({ editingBlocked: false });
        return;
      }
      if (!result) {
        set({ recoveryPrompt: null, editingBlocked: false });
        return;
      }
      const recovered: RecoverySlices = {
        project: result.recovery.snapshot.project,
        theme: result.recovery.snapshot.theme,
        screens: result.recovery.snapshot.screens,
        ...(result.recovery.snapshot.credits ? { credits: result.recovery.snapshot.credits } : {}),
      };
      const disk = sliceOf(state.snapshot);
      if (slicesEqual(disk, recovered)) {
        const cleared = result.aside != null ? state.api.recoveryDropAside(result.aside) : state.api.recoveryClear();
        const gone = await cleared.then(() => true, () => false);
        if (gone && result.earlier_ms != null) return checkRecoveryOnOpen(generation);
        if (generation === projectGeneration) set({ recoveryPrompt: null, editingBlocked: false });
        return;
      }
      clearRecoveryTimer();
      set({
        editingBlocked: true,
        recoveryPrompt: {
          savedAtMs: result.recovery.saved_at_ms,
          projectTitle: result.recovery.project_title,
          snapshot: recovered,
          diskChanged: result.disk_changed,
          otherInstanceAlive: result.other_instance_alive,
          otherInstanceId: result.other_instance_id ?? null,
          otherPid: result.other_pid ?? null,
          aside: result.aside ?? null,
          earlierMs: result.earlier_ms ?? null,
          notKept: false,
        },
      });
      // Edits this very editor kept a moment ago: nothing to ask about.
      if (restarting && result.own && result.aside == null && !result.disk_changed) {
        get().restoreRecovery();
        restarting.restored = true;
      }
    }
    const tutorialLocale = () => getLocale();
    const tutorialActive = () => {
      const info = get().tutorialInfo;
      if (!info?.available || !info.baseline) return null;
      const path = get().path;
      if (!path || !info.working_project) return null;
      const norm = (value: string) => value.replace(/[\\/]+$/, "");
      return norm(path) === norm(info.working_project) ? info : null;
    };
    /** Unsaved edits are asked about before another project takes their place.
     * False: this project stays. */
    const mayLeave = async (): Promise<boolean> => {
      if (!get().snapshot) return true;
      const generation = projectGeneration;
      while (get().saving) await new Promise((resolve) => setTimeout(resolve, 50));
      if (generation !== projectGeneration || isEditingBlocked()) return false;
      // Edits made while the save ran are asked about too.
      while (get().dirty) {
        const answer = await askSave(get().snapshot!.project.meta.title);
        if (answer === "cancel" || generation !== projectGeneration || get().saving) return false;
        if (answer === "discard") break;
        if (!(await get().save())) return false;
      }
      // A copy still being written belongs to this project, not to the next one.
      clearRecoveryTimer();
      await recoveryInFlight;
      return generation === projectGeneration;
    };
    /** The next press of the cross closes the window without the edits. */
    let warnedUntil = 0;
    const warnBeforeClosing = () => {
      warnedUntil = Date.now() + CLOSE_AGAIN_MS;
      set({ closeWarning: true });
      setTimeout(() => {
        if (Date.now() >= warnedUntil) set({ closeWarning: false });
      }, CLOSE_AGAIN_MS);
    };
    /** Edits the artist chose not to keep: once the project is really left, it
     * must not offer them again. Call it before the switch, the result after. */
    const droppedEdits = () => {
      const { snapshot, path, dirty } = get();
      const left = snapshot && dirty ? snapshot.path ?? path : null;
      return async () => {
        if (left) await api.recoveryClear(left).catch(() => undefined);
      };
    };
    /** The window closes: no recovery copy may be written after the answer. */
    let closing = false;
    let closeAsked: Promise<boolean> | null = null;
    const mayClose = async (): Promise<boolean> => {
      // Some fields hand their text over only when they are left.
      const field = document.activeElement as HTMLElement | null;
      field?.blur?.();
      for (;;) {
        while (get().saving) await new Promise((resolve) => setTimeout(resolve, 50));
        // Edits waiting in "Restore?" stay in their copy.
        if (!get().dirty || isEditingBlocked()) return true;
        const generation = projectGeneration;
        void api.windowShow?.().catch(() => undefined);
        if (confirmBroken()) {
          // Nobody can be asked: the copy answers, or the second press.
          if (!(await get().keepCopy()) && Date.now() >= warnedUntil) {
            warnBeforeClosing();
            return false;
          }
          closing = true;
          return true;
        }
        if (await mayLeave()) {
          closing = true;
          await droppedEdits()();
          return true;
        }
        if (confirmBroken()) continue;
        // Another project came up meanwhile: the answer was not about it.
        if (generation === projectGeneration) break;
      }
      if (field?.isConnected) field.focus?.();
      return false;
    };
    const isOpen = (path: string | null | undefined) => {
      const norm = (value: string) => value.replace(/[\\/]+$/, "");
      const { snapshot, path: open } = get();
      return Boolean(snapshot && path && [snapshot.path, open].some((one) => one && norm(one) === norm(path)));
    };
    /** The next project could not be opened: this one goes on with its edits. */
    const stay = () => {
      if (get().snapshot && get().dirty && !get().recoveryPrompt) scheduleRecovery(RECOVERY_FIRST_DELAY_MS);
    };
    /** Another project (or none) is on the screen: nothing of the last one stays. */
    const adopt = (snapshot: ProjectSnapshot | null, path: string | null, extra: Partial<EditorState> = {}) => {
      projectGeneration += 1;
      resetRecoveryTracking();
      restoredAside = null;
      warnedUntil = 0;
      history.reset();
      savedBaseline = snapshot ? sliceOf(snapshot) : null;
      tooBigTold = false;
      void api.previewClose().catch(() => undefined);
      set({
        openings: get().openings + 1,
        startsNew: false,
        snapshot,
        screens: snapshot?.screens ?? null,
        path,
        dirty: false,
        saving: false,
        error: null,
        errorSource: null,
        errorProblems: false,
        errorPreviewSource: null,
        notice: null,
        noticeKey: null,
        recoveryTooBig: null,
        ...historyFlags(),
        historyRevision: get().historyRevision + 1,
        visualEditMode: false,
        visualSelectedId: null, visualHelpRow: null, visualHelpTab: 0, visualCredits: null, visualSplashEntry: 0, visualOptionsTab: 0, visualSelectedPlace: null,
        requestedStep: null,
        requestedField: null,
        requestedScreensField: null,
        requestedThemeField: null,
        requestedThemeWorkspace: null,
        requestedPreviewScreen: null,
        recoveryPrompt: null,
        closeWarning: false,
        editingBlocked: false,
        sceneId: snapshot?.project.meta.start_scene ?? null,
        tab: "scenes",
        sceneView: "editor",
        graphFocus: null,
        namingScene: null,
        runtimeIssues: [],
        preview: null,
        previewEnded: false,
        previewError: null,
        ...extra,
      });
      return projectGeneration;
    };
    const adoptTutorialSnapshot = async (
      snapshot: ProjectSnapshot,
      path: string,
      info: TutorialInfo | null,
      panelOpen: boolean,
      dropEdits: () => Promise<void>,
    ) => {
      const generation = adopt(snapshot, path, {
        editingBlocked: true,
        tutorialInfo: info,
        tutorialPanelOpen: tutorialFoldFor(path) ?? panelOpen,
      });
      await dropEdits();
      await checkRecoveryOnOpen(generation);
    };
    const persistTutorial = async (completed: TutorialStepId[], floor: TutorialStyleFloor) => {
      const api = tutorialApi(get().api);
      if (!api) return;
      const info = get().tutorialInfo;
      try {
        await api.tutorialSetProgress(completed, floor);
        if (info) set({ tutorialInfo: { ...info, completed, style_floor: floor } });
      } catch (error) {
        set({ ...apiErrorFields(error), errorProblems: false, errorPreviewSource: null });
      }
    };
    return {
    api,
    openings: 0,
    startsNew: false,
    snapshot: null,
    screens: null,
    path: null,
    recent: [],
    infoMock: true,
    osLocale: null,
    dirty: false,
    canUndo: false,
    canRedo: false,
    historyRevision: 0,
    trials: 0,
    trialsCancelled: 0,
    visualEditMode: false,
    visualSelectedId: null, visualHelpRow: null, visualHelpTab: 0, visualCredits: null, visualSplashEntry: 0, visualOptionsTab: 0, visualSelectedPlace: null,
    windowRestarted: null,
    recoveryPrompt: null,
    closeWarning: false,
    saving: false,
    editingBlocked: false,
    error: null,
    errorSource: null,
    errorProblems: false,
    errorPreviewSource: null,
    notice: null,
    noticeKey: null,
    noticeTone: "info",
    recoveryTooBig: null,
    saveCount: 0,
    tab: "scenes",
    sceneView: "editor",
    sceneId: null,
    graphFocus: null,
    namingScene: null,
    requestedStep: null,
    requestedField: null,
    requestedScreensField: null,
    requestedThemeField: null,
    requestedThemeWorkspace: null,
    requestedPreviewScreen: null,
    tutorialInfo: null,
    tutorialPanelOpen: false,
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
        set({ recent, infoMock: info.mock, osLocale: info.os_locale ?? null });
      } catch (error) {
        set({ ...apiErrorFields(error), errorProblems: false, errorPreviewSource: null });
      }
    },
    async refreshAssets() {
      const { snapshot, api } = get();
      if (!snapshot) return;
      const generation = projectGeneration;
      try {
        const assets = await api.assetsList();
        const current = get().snapshot;
        if (!current || generation !== projectGeneration) return;
        if (!assetsChanged(assetFingerprints(snapshot.assets), assetFingerprints(assets))) {
          return;
        }
        set({ snapshot: { ...current, assets } });
      } catch (error) {
        set({ ...apiErrorFields(error), errorProblems: false, errorPreviewSource: null });
      }
    },
    async openDemo() {
      await get().openPath("demo");
    },
    async refreshTutorial() {
      const api = tutorialApi(get().api);
      if (!api) return;
      try {
        const info = await api.tutorialInfo(tutorialLocale());
        set({ tutorialInfo: info, tutorialPanelOpen: info.available ? get().tutorialPanelOpen : false });
      } catch {
        set({ tutorialInfo: null });
      }
    },
    async startTutorial() {
      const api = tutorialApi(get().api);
      if (!api) return;
      if (tutorialActive()) {
        get().setTutorialPanelOpen(true);
        return;
      }
      if (!(await mayLeave())) return;
      set({ saving: true, error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        const dropEdits = droppedEdits();
        const snapshot = await api.tutorialStart(tutorialLocale());
        const info = await api.tutorialInfo(tutorialLocale());
        await adoptTutorialSnapshot(snapshot, info.working_project ?? "tutorial", info, true, dropEdits);
        await get().loadRecent();
      } catch (error) {
        set({ saving: false, ...apiErrorFields(error), errorProblems: false, errorPreviewSource: null });
        stay();
      }
    },
    async resetTutorial() {
      const api = tutorialApi(get().api);
      // The tutorial's own edits go with the reset, which has been agreed to.
      if (!api || (!tutorialActive() && !(await mayLeave()))) return;
      set({ saving: true, error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        await recoveryInFlight;
        const dropEdits = droppedEdits();
        const snapshot = await api.tutorialReset(tutorialLocale());
        const info = await api.tutorialInfo(tutorialLocale());
        await adoptTutorialSnapshot(snapshot, info.working_project ?? "tutorial", info, true, dropEdits);
        set({ notice: t("tutorial.resetDone"), noticeKey: "tutorial.resetDone", noticeTone: "info" });
        await get().loadRecent();
      } catch (error) {
        set({ saving: false, ...apiErrorFields(error), errorProblems: false, errorPreviewSource: null });
        stay();
      }
    },
    async openExample() {
      const api = tutorialApi(get().api);
      if (!api) {
        await get().openDemo();
        return;
      }
      if (isOpen(examplePath) || !(await mayLeave())) return;
      set({ saving: true, error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        const dropEdits = droppedEdits();
        const opened = await api.exampleOpen();
        examplePath = opened.path;
        await adoptTutorialSnapshot(opened.snapshot, opened.path, get().tutorialInfo, false, dropEdits);
        await get().loadRecent();
        void get().refreshTutorial();
      } catch (error) {
        set({ saving: false, ...apiErrorFields(error), errorProblems: false, errorPreviewSource: null });
        stay();
      }
    },
    async syncTutorialProgress(completed, styleFloor) {
      await persistTutorial(completed, styleFloor);
    },
    async recordTutorialAction(step) {
      const info = tutorialActive();
      if (!info) return;
      const next = withAction(info.completed, step);
      if (sameProgress(next, info.completed)) return;
      await persistTutorial(next, info.style_floor);
    },
    async recordTutorialStyle(beforeTheme, afterTheme) {
      const info = tutorialActive();
      if (!info) return;
      const floor = styleFloorAfterApply(info.style_floor, beforeTheme, afterTheme);
      const next = withAction(info.completed, "apply_style");
      set({ tutorialInfo: { ...info, completed: next, style_floor: floor } });
      await persistTutorial(next, floor);
    },
    setTutorialPanelOpen(open) {
      rememberTutorialFold(get().path, open);
      set({ tutorialPanelOpen: open });
    },
    requestThemeView(req) {
      set({
        tab: "theme",
        requestedThemeWorkspace: req.workspace ?? null,
        requestedPreviewScreen: req.previewScreen ?? null,
      });
    },
    clearThemeViewRequest() {
      set({ requestedThemeWorkspace: null, requestedPreviewScreen: null });
    },
    focusTutorialStep(sceneId, stepId, field = null) {
      const project = get().snapshot?.project;
      const scene = project?.scenes?.[sceneId];
      if (!scene) return;
      const index = scene.steps.findIndex((item) => item.id === stepId);
      set({
        tab: "scenes",
        sceneView: "editor",
        sceneId,
        requestedStep: { sceneId, step: index >= 0 ? index : 0 },
        requestedField: field ?? null,
        requestedScreensField: null,
        requestedThemeField: null,
      });
    },
    async openPath(path) {
      if (isOpen(path) || !(await mayLeave())) return;
      set({ saving: true, error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        const dropEdits = droppedEdits();
        const snapshot = await api.projectOpen(path);
        const generation = adopt(snapshot, path, { editingBlocked: true });
        await dropEdits();
        await checkRecoveryOnOpen(generation);
        await get().loadRecent();
        void get().refreshTutorial();
      } catch (error) {
        set({ saving: false, ...apiErrorFields(error) });
        stay();
      }
    },
    async create(req) {
      if (!(await mayLeave())) return;
      set({ saving: true, error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        const dropEdits = droppedEdits();
        const snapshot = await api.projectCreate(req);
        adopt(snapshot, snapshot.path ?? req.parent_dir);
        await dropEdits();
        await get().loadRecent();
      } catch (error) {
        set({ saving: false, ...apiErrorFields(error) });
        stay();
      }
    },
    async leaveToStart(newProject = false) {
      if (!get().snapshot || !(await mayLeave())) return false;
      const dropEdits = droppedEdits();
      await api.projectClose().catch(() => undefined);
      adopt(null, null, { startsNew: newProject, tutorialPanelOpen: false });
      await dropEdits();
      await get().loadRecent();
      return true;
    },
    closeWindow() {
      // Closing it again while the question is open or a save runs asks nothing new.
      if (closeAsked) {
        if (get().dirty) void api.windowShow?.().catch(() => undefined);
        return closeAsked;
      }
      closeAsked = mayClose().finally(() => { closeAsked = null; });
      return closeAsked;
    },
    async save() {
      const { snapshot, api } = get();
      if (!snapshot || isEditingBlocked()) return false;
      history.endGroup();
      history.dropJoin();
      const savedSlices = sliceOf(snapshot);
      set({ saving: true, error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null });
      try {
        const creditsChanged =
          savedBaseline?.credits === undefined || JSON.stringify(savedBaseline.credits) !== JSON.stringify(savedSlices.credits);
        await api.projectSave({
          project: snapshot.project,
          theme: snapshot.theme,
          screens: snapshot.screens,
          // Untouched credits are never rewritten (or removed) on disk.
          ...(creditsChanged && savedSlices.credits ? { credits: savedSlices.credits } : {}),
        });
        savedBaseline = savedSlices;
        const current = currentSlices();
        const dirtyNow = current ? dirtyFor(current) : false;
        resetRecoveryTracking();
        try {
          await api.recoveryClear();
          if (restoredAside !== null) await api.recoveryDropAside(restoredAside);
          restoredAside = null;
        } catch {
          /* cleanup is best-effort */
        }
        warnedUntil = 0;
        set({
          closeWarning: false,
          saving: false,
          dirty: dirtyNow,
          // The status bar says "Saved" (with a short highlight); no banner
          // over the preview (#xxy9c2rp).
          saveCount: get().saveCount + 1,
        });
        if (dirtyNow) scheduleRecovery(RECOVERY_FIRST_DELAY_MS);
        return true;
      } catch (error) {
        set({ saving: false, ...apiErrorFields(error) });
        return false;
      }
    },
    async saveIfDirty() {
      const { dirty } = get();
      if (isEditingBlocked()) return false;
      return dirty ? get().save() : true;
    },
    undo() {
      if (get().saving || isEditingBlocked()) return;
      const previous = history.undo();
      if (previous) restore(previous);
    },
    redo() {
      if (get().saving || isEditingBlocked()) return;
      const next = history.redo();
      if (next) restore(next);
    },
    setEditingBlocked(blocked) {
      set({ editingBlocked: blocked });
    },
    setVisualEditMode(active) {
      set({ visualEditMode: active, ...(active ? {} : { visualSelectedId: null, visualHelpRow: null, visualHelpTab: 0, visualCredits: null, visualSplashEntry: 0, visualOptionsTab: 0, visualSelectedPlace: null }) });
    },
    setVisualSelectedId(id) {
      set({
        visualSelectedId: id,
        // The row belongs to the help rows element only; the tab to the tabs element.
        ...(id === "help.rows" ? {} : { visualHelpRow: null }),
        ...(id?.startsWith("extras.credits") ? {} : { visualCredits: null }),
        ...(id?.startsWith("splash.text.") ? {} : { visualSplashEntry: 0 }),
        ...(id ? {} : { visualSelectedPlace: null }),
      });
    },
    setVisualHelpRow(selection) {
      set({ visualHelpRow: selection });
    },
    setVisualHelpTab(tab) {
      set({ visualHelpTab: Math.max(0, Math.floor(Number.isFinite(tab) ? tab : 0)) });
    },
    setVisualCredits(selection) {
      set({ visualCredits: selection });
    },
    setVisualSplashEntry(entry) {
      set({ visualSplashEntry: Math.max(0, Math.floor(Number.isFinite(entry) ? entry : 0)) });
    },
    setVisualOptionsTab(tab) {
      set({ visualOptionsTab: Math.max(0, Math.floor(Number.isFinite(tab) ? tab : 0)) });
    },
    setVisualSelectedPlace(place) {
      set({ visualSelectedPlace: place });
    },
    beginHistoryGroup() {
      history.beginGroup();
    },
    endHistoryGroup() {
      history.endGroup();
    },
    beginTrial() {
      const start = currentSlices();
      if (!start || isEditingBlocked()) return;
      trialStart = start;
      history.beginTrial();
      set({ trials: get().trials + 1 });
    },
    endTrial() {
      trialStart = null;
      history.endTrial();
    },
    cancelTrial() {
      const snapshot = get().snapshot;
      const now = currentSlices();
      // Undo or a renamed file closed it in between: there is nothing to go back to.
      if (!history.inTrial) trialStart = null;
      if (!trialStart || !snapshot || !now || isEditingBlocked()) return;
      const start = trialStart;
      const changed = !slicesEqual(now, start);
      history.cancelTrial();
      history.beginTrial();
      set({
        snapshot: { ...snapshot, project: start.project, theme: start.theme, screens: start.screens, credits: start.credits ?? null },
        screens: start.screens,
        dirty: dirtyFor(start),
        ...historyFlags(),
        trialsCancelled: get().trialsCancelled + 1,
      });
      if (changed) scheduleValidation(get);
      syncRecoveryAfterEdit();
    },
    joinNextEdit() {
      history.joinNext();
    },
    async keepCopy() {
      for (;;) {
        while (recoveryInFlight || get().saving) {
          if (recoveryInFlight) await recoveryInFlight;
          else await new Promise((resolve) => setTimeout(resolve, 50));
        }
        const { snapshot, dirty } = get();
        if (!snapshot || !dirty || closing) return true;
        const slices = sliceOf(snapshot);
        if (recoveryWritten && refsEqual(recoveryWritten, slices)) return true;
        // A copy that failed a moment ago is tried once more.
        recoveryNeedsEditAfterFailure = false;
        await performRecoveryWrite();
        if (recoveryFailed) return false;
      }
    },
    async leaveBroken() {
      if (!(await get().keepCopy())) return get().leaveToStart();
      clearRecoveryTimer();
      await api.projectClose().catch(() => undefined);
      adopt(null, null, { startsNew: false, tutorialPanelOpen: false });
      await get().loadRecent();
      return true;
    },
    async closeBroken() {
      if (await get().keepCopy()) closing = true;
      else if (!(await get().closeWindow())) return;
      await api.editorClose?.();
    },
    async flushRecovery() {
      await performRecoveryWrite();
    },
    restoreRecovery() {
      const state = get();
      const prompt = state.recoveryPrompt;
      if (!prompt || !state.snapshot) return;
      const disk = sliceOf(state.snapshot);
      const recovered = prompt.snapshot;
      history.reset();
      savedBaseline = disk;
      resetRecoveryTracking();
      restoredAside = prompt.aside;
      set({
        snapshot: {
          ...state.snapshot,
          project: recovered.project,
          theme: recovered.theme,
          screens: recovered.screens,
          ...(recovered.credits ? { credits: recovered.credits } : {}),
        },
        screens: recovered.screens,
        sceneId: clampSceneId(recovered.project, state.sceneId),
        requestedStep: null,
        requestedField: null,
        requestedScreensField: null,
        requestedThemeField: null,
        dirty: !slicesEqual(recovered, disk),
        ...historyFlags(),
        historyRevision: state.historyRevision + 1,
        recoveryPrompt: null,
        editingBlocked: false,
        notice: null,
        error: null,
        errorSource: null,
        errorProblems: false,
        errorPreviewSource: null,
      });
      scheduleRecovery(RECOVERY_FIRST_DELAY_MS);
      scheduleValidation(get);
    },
    async reopenAfterRestart() {
      const restart = await api.windowRestarted().catch(() => null);
      if (!restart) return;
      const mine = { restored: false };
      if (restart.project_path) {
        restarting = mine;
        await get().openPath(restart.project_path);
        restarting = null;
      }
      set({ windowRestarted: mine });
    },
    async discardRecovery() {
      const prompt = get().recoveryPrompt;
      if (!prompt) return;
      if (prompt.otherInstanceAlive) {
        // The recovery copy belongs to another live editor window; closing the
        // prompt must not delete its unsaved work.
        resetRecoveryTracking();
      } else if (prompt.aside !== null) {
        await api.recoveryDropAside(prompt.aside).catch(() => undefined);
      } else {
        await clearRecoveryCopy();
      }
      if (!prompt.otherInstanceAlive && prompt.earlierMs !== null) {
        await checkRecoveryOnOpen(projectGeneration);
        return;
      }
      get().closeRecoveryPrompt();
    },
    async setRecoveryAside() {
      const prompt = get().recoveryPrompt;
      if (!prompt) return;
      if (!prompt.otherInstanceAlive && prompt.aside === null) {
        try {
          await api.recoverySetAside();
        } catch {
          // Opened now, the project would soon write another copy over this one.
          if (get().recoveryPrompt === prompt) set({ recoveryPrompt: { ...prompt, notKept: true } });
          return;
        }
      }
      if (get().recoveryPrompt === prompt) get().closeRecoveryPrompt();
    },
    closeRecoveryPrompt() {
      resetRecoveryTracking();
      history.reset();
      set({
        recoveryPrompt: null,
        editingBlocked: false,
        ...historyFlags(),
        notice: null,
        error: null,
        errorSource: null,
        errorProblems: false,
        errorPreviewSource: null,
      });
    },
    mutateProject(mutator) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
      const project = mutator(snapshot.project);
      if (project === snapshot.project) return;
      commit({ project, theme: snapshot.theme, screens: snapshot.screens });
    },
    setCreditsText(text) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
      const current = snapshot.credits ?? { file: "CREDITS.md" as const, text: "" };
      if (current.text === text) return;
      commit({
        project: snapshot.project,
        theme: snapshot.theme,
        screens: snapshot.screens,
        credits: { ...current, text },
      });
    },
    async applyAssetRename(from, to) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked() || from === to) return 0;
      const before = sliceOf(snapshot);
      const result = rewriteAssetReferences(before.project, before.theme, before.screens, from, to);
      const next = { project: result.project, theme: result.theme, screens: result.screens, credits: before.credits };
      history.rewriteSnapshots((slices) => {
        const rewritten = rewriteAssetReferences(slices.project, slices.theme, slices.screens, from, to);
        return { ...slices, project: rewritten.project, theme: rewritten.theme, screens: rewritten.screens };
      });
      // The file is renamed on disk right away. Write the saved baseline with
      // only its references rewritten, so a later close/reopen stays consistent
      // without saving other unsaved edits.
      let saveFailure: unknown = null;
      if (savedBaseline) {
        const baselineResult = rewriteAssetReferences(
          savedBaseline.project,
          savedBaseline.theme,
          savedBaseline.screens,
          from,
          to,
        );
        const baselineNext = {
          project: baselineResult.project,
          theme: baselineResult.theme,
          screens: baselineResult.screens,
          credits: savedBaseline.credits,
        };
        try {
          await api.projectSave({
            project: baselineNext.project,
            theme: baselineNext.theme,
            screens: baselineNext.screens,
          });
          savedBaseline = baselineNext;
        } catch (error) {
          saveFailure = error;
        }
      }
      const notice = t("assets.renameDone", {
        old: from.split("/").pop() ?? from,
        next: to.split("/").pop() ?? to,
        count: getLocale() === "ru" ? String(result.replaced) : tp("assets.renamePlaces", result.replaced),
      });
      set({
        snapshot: {
          ...snapshot,
          project: next.project,
          theme: next.theme,
          screens: next.screens,
          assets: snapshot.assets.map((asset) =>
            asset.path === from ? { ...asset, path: to } : asset,
          ),
        },
        screens: next.screens,
        dirty: dirtyFor(next),
        ...historyFlags(),
        notice: saveFailure ? null : notice,
        // The Shell shows noticeKey before notice; a stale key would hide this text.
        noticeKey: null,
        noticeTone: "info",
        ...(saveFailure
          ? apiErrorFields(saveFailure, { wrap: "assets.renameSaveFailed" })
          : { error: null, errorSource: null }),
        errorProblems: false,
        errorPreviewSource: null,
      });
      scheduleValidation(get);
      syncRecoveryAfterEdit();
      return result.replaced;
    },
    getScreens() {
      return get().snapshot?.screens ?? get().screens;
    },
    setScreens(screens) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
      const next = screens === null ? null : cloneScreens(screens);
      commit({ project: snapshot.project, theme: snapshot.theme, screens: next });
    },
    patchScreens(patch) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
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
      if (isEditingBlocked()) return false;
      const current = get().snapshot?.screens ?? emptyScreens();
      const result = screensEdit.renameAchievement(current, index, id);
      if (result.error) {
        set({
          ...textErrorFields(`screens.idError.${result.error}` as MessageKey),
          errorProblems: false,
          errorPreviewSource: null,
          notice: null,
        });
        return false;
      }
      set({ error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null });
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
          ...(snapshot.credits ? { credits: snapshot.credits } : {}),
        });
        const current = get().snapshot;
        if (
          !current ||
          current.project !== snapshot.project ||
          current.theme !== snapshot.theme ||
          current.screens !== snapshot.screens ||
          current.credits !== snapshot.credits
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
        set({ ...apiErrorFields(error), errorProblems: false, errorPreviewSource: null });
      }
    },
    addScene(place, keep = (project) => project) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return "";
      const scene = createScene(snapshot.project);
      if (place) scene.graph_pos = place;
      const project = {
        ...snapshot.project,
        scenes: { ...snapshot.project.scenes, [scene.id]: scene },
      };
      commit(
        { project: keep(project), theme: snapshot.theme, screens: snapshot.screens },
        { sceneId: scene.id },
      );
      set({ namingScene: scene.id });
      return scene.id;
    },
    deleteScene(sceneId, keep = (project) => project) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
      if (sceneId === snapshot.project.meta.start_scene) {
        set({ ...textErrorFields("error.chooseStart"), errorProblems: false, errorPreviewSource: null });
        return;
      }
      const project = removeScene(snapshot.project, sceneId);
      if (!project) {
        set({ ...textErrorFields("error.needScene"), errorProblems: false, errorPreviewSource: null });
        return;
      }
      const nextScene = Object.keys(project.scenes)[0] ?? null;
      commit(
        { project: keep(project), theme: snapshot.theme, screens: snapshot.screens },
        { sceneId: get().sceneId === sceneId ? nextScene : get().sceneId },
      );
    },
    renameScene(sceneId, title) {
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => ({ ...scene, title })),
      );
    },
    setStartScene(sceneId, keep = (project) => project) {
      get().mutateProject((project) => keep({
        ...project,
        meta: { ...project.meta, start_scene: sceneId },
      }));
    },
    nameScene(sceneId) {
      set({ namingScene: sceneId });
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
    insertStep(sceneId, index, type) {
      const { snapshot } = get();
      if (!snapshot) return;
      const scene = snapshot.project.scenes[sceneId];
      if (!scene) return;
      const at = Math.max(0, Math.min(index, scene.steps.length));
      // A caption has no speaker; a line is said by who is on the stage there.
      const step = type === "caption"
        ? { ...(createStep("line", snapshot.project, scene, at) as Extract<Step, { type: "line" }>), speaker: null, presentation: "caption" as const }
        : createStep(type, snapshot.project, scene, at);
      get().mutateProject((project) =>
        updateScene(project, sceneId, (scene) => ({
          ...scene,
          steps: [...scene.steps.slice(0, at), step, ...scene.steps.slice(at)],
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
    setVariableName(id, name) {
      const trimmed = (name ?? "").trim();
      get().mutateProject((project) => ({
        ...project,
        meta: {
          ...project.meta,
          variables: project.meta.variables.map((variable) => {
            if (variable.id !== id) return variable;
            if (!trimmed) {
              const next = { ...variable };
              delete next.name;
              return next;
            }
            return { ...variable, name: trimmed };
          }),
        },
      }));
    },
    updateTheme(theme) {
      const snapshot = get().snapshot;
      if (!snapshot || isEditingBlocked()) return;
      // Choosing a sound for a tab or small control lets it play, in the same undo step.
      commit({ project: snapshot.project, theme: withControlSounds(snapshot.theme, theme), screens: snapshot.screens });
    },
    async startPreview() {
      const { snapshot, sceneId } = get();
      if (!snapshot || isEditingBlocked()) return;
      // Typing on the stage closes while the story plays.
      leaveStage();
      const scene = sceneId ?? snapshot.project.meta.start_scene;
      // On Scenes, Play starts at the selected moment (the step index there is this scene's).
      const sceneData = snapshot.project.scenes[scene];
      const start = get().tab === "scenes" && sceneData ? playStart(sceneData, getSceneStepIndex(), getSceneExitSelected()) : null;
      // The stage the scenes leading in left, as the scene's still shows it (#f7na4bzp).
      const leadIn = sceneData ? playerLeadIn(snapshot.project, scene, playerLeadInVersion()) : [];
      try {
        const info = await get().api.previewStart({
          start_scene: scene,
          ...(start?.stepId ? { start_step: start.stepId } : {}),
          ...(leadIn.length ? { lead_in: leadIn } : {}),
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
            errorSource: null,
            errorProblems: false,
            errorPreviewSource: null,
          });
        }
        void get().recordTutorialAction("press_play");
      } catch (error) {
        const info = previewErrorInfo(error);
        set({
          ...apiErrorFields(error, { fallback: info.message }),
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
        reason: "runtime_stuck",
        scene,
        step: null,
        field: "runtime",
        message: t("error.stuck", { scene }),
        params: { scene, scene_title: scene },
        target: { kind: "story_scene", sceneId: scene },
      };
      set((state) => ({ runtimeIssues: [...state.runtimeIssues, issue] }));
    },
    previewFailed(error) {
      set((state) => ({
        previewError: error,
        // While the preview is open, PreviewErrorNotice shows the failure instead.
        ...(state.preview
          ? {}
          : apiErrorFields(error, {
              wrap: "error.previewFailed",
              ...(typeof error === "string" ? { fallback: error } : {}),
            })),
      }));
    },
    previewWarning(warning) {
      const code =
        typeof warning === "string"
          ? "missing_asset.runtime_warning"
          : warning.code || "missing_asset.runtime_warning";
      const message = typeof warning === "string" ? warning : warning.message;
      const assetPath =
        typeof warning === "string" ? undefined : warning.assetPath ?? warning.asset_path;
      const dot = code.indexOf(".");
      const kind = dot > 0 ? code.slice(0, dot) : "missing_asset";
      const reason = dot > 0 ? code.slice(dot + 1) : "runtime_warning";
      const issue: Issue = {
        severity: "warning",
        kind: kind as Issue["kind"],
        reason,
        scene: null,
        step: null,
        field: "runtime",
        message,
        params: assetPath ? { asset: assetPath, path: assetPath } : {},
        target: assetPath
          ? { kind: "asset", assetPath }
          : { kind: "none", reason: "global" },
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
      set({ tab: "scenes", sceneView: "editor", sceneId: id, namingScene: null });
    },
    showSceneOnGraph(id) {
      const seq = (get().graphFocus?.seq ?? 0) + 1;
      set({
        tab: "map",
        sceneView: "editor",
        sceneId: id,
        graphFocus: { sceneId: id, seq },
      });
    },
    setTab(tab) {
      // Screens opens on the screen it shows, with nothing of the scene's
      // stage still selected (QA P2-4: a choice answer picked on the stage
      // left "Choice / In-game" in the inspector over the Title preview).
      // A caller that opens a given element sets it after this. Closing
      // Problems or Export goes back to what was selected before.
      const from = get().tab;
      if (tab !== from) set({ namingScene: null });
      if (tab === "theme" && from !== "theme" && from !== "problems" && from !== "export") set({ tab, visualSelectedId: null, visualSelectedPlace: null });
      else set({ tab });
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
      set({ error: null, errorSource: null, errorProblems: false, errorPreviewSource: null, notice: null, noticeKey: null, noticeTone: "info" });
    },
    };
  });
}
