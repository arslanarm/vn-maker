import { BreakHere } from "../broken/breakHere";
import { BrokenBoundary } from "../broken/Broken";
import { useEffect, useMemo, useRef, useState } from "react";
import { InfoNotice } from "../components/InfoNotice";
import { BannerSlotContext, StageNoteSlotContext } from "../components/BannerSlot";
import { ProjectMenu } from "../components/ProjectMenu";
import { RecoveryTooBigNote } from "../components/RecoveryTooBigNote";
import { WindowRestartedNote } from "../components/WindowRestartedNote";
import { t, tp } from "../i18n";
import { useI18n } from "../I18nProvider";
import { LanguageSwitch } from "../components/LanguageSwitch";
import { HelpMenu, TutorialPanel } from "../components/TutorialUI";
import { isTutorialProjectPath } from "../tutorial/types";
import type { Tab } from "../state/editor";
import { isSaveShortcut, saveDisabled } from "../save";
import { watchColourWindows } from "../colourWindow";
import { saveFromKeyboard } from "../saveKey";
import { historyTargetOf, runHistoryKey, watchFieldTyping } from "../fieldTyping";
import { historyShortcutAction, isEditableTarget, selectsWholeEditor } from "../historyShortcuts";
import { useEditor } from "../store";
import { LibraryScreen } from "./LibraryScreen";
import { ExportScreen } from "./ExportScreen";
import { StoreErrorBanner } from "../components/StoreErrorBanner";
import { GraphView } from "./GraphView";
import { ProblemsPanel, issueKey, missingKind, isExitIssue } from "./ProblemsPanel";
import { StepPreview } from "./StepPreview";
import type { Issue } from "../gen/Issue";
import { problemTone } from "../problems/tone";
import { presentIssue, targetActionLabel } from "../problems/present";
import { navigateToTarget, targetIsFixable } from "../state/navigate";
import { ProjectScreen } from "./ProjectScreen";
import { SceneEditor } from "./SceneEditor";
import { ThemeScreen } from "./ThemeScreen";
import { ScreenPreview } from "./ScreenPreview";
import { GameWindowSwitch } from "./GameWindowSwitch";
import { ScreenCards } from "./ScreenCards";
import { stills } from "../visual/stills";
import { importToShelf, openEffect, openEnding, takePendingOpen, useStage } from "../visual/stageSession";
import { errorMessage } from "../errors";
import { deleteStepCard, duplicateStepCard, moveStepCard } from "../visual/stepCommands";
import { afterInsert } from "../scene/stepActions";
import { escapeIn, nextRegion, panelShiftTabBack } from "../visual/keyboardRegions";
import { focusRegion, focusStage, isFirstInPanel, presentRegions, regionOf } from "../visual/regionFocus";
import type { PreviewGameState, PreviewScreenId } from "./preview-intent";
import { StageContext } from "../v2/stage";
import { setScenePanel, setSceneStepIndex, useSceneExitSelected, useSceneStepIndex, useThemeGameState, useThemeScreen } from "../v2/stage";
import { stepKindKey, stepSummary } from "../scene/model";
import { sceneListOrder } from "../scene/sceneListOrder";
import { MomentStrip, type StripMode } from "../scene/MomentStrip";
import { groupSceneMoments, momentForStep, playStart, stepForMoment } from "../scene/moments";
import { getSceneStepIndex } from "../v2/stage";
import { themeForEditing } from "../theme/defaults";
import { onPageScroll, pageSpan, pageTo, pageTop, usePageMovesDrags } from "../visual/pageScroll";

const TAB_ICONS: Record<string, string> = { scenes: "clapperboard", map: "map", theme: "layout-template", library: "images", project: "settings" };
const TABS: { id: Tab; labelKey: Parameters<typeof t>[0] }[] = [
  { id: "scenes", labelKey: "shell.tab.scenes" },
  { id: "map", labelKey: "shell.tab.map" },
  { id: "theme", labelKey: "shell.tab.theme" },
  { id: "library", labelKey: "shell.tab.library" },
  { id: "project", labelKey: "shell.tab.project" },
];


/** Whether a file dropped on this element is "beside the stage": not on the
 * stage, and not on the Characters shelf (both import on their own). */
export function dropLandsBesideStage(element: Element | null, shelfTab: string): boolean {
  if (!element) return true;
  if (element.closest('[data-testid="story-stage"]')) return false;
  if (shelfTab === "characters" && element.closest('[data-testid="shelf-scroll"]')) return false;
  return true;
}

async function dropBesideStage(files: Array<File | string>) {
  try {
    await importToShelf(files);
  } catch (cause) {
    useStage.setState({ note: { text: errorMessage(cause) } });
  }
}

export function Shell() {
  useI18n();
  const { locale } = useI18n();
  const noticeKey = useEditor((state) => state.noticeKey);
  const screenPrefix = t("preview.screenPrefix");
  const [prevTab, setPrevTab] = useState<Tab>("scenes");
  const [stripMode, setStripMode] = useState<StripMode>("moments");
  const [exitSelected, setExitSelected] = useSceneExitSelected();
  const [problemIssue, setProblemIssue] = useState<Issue | null>(null);
  const [pendingDrop, setPendingDrop] = useState<File[] | null>(null);
  const {
    snapshot,
    tab,
    sceneView,
    sceneId,
    dirty,
    canUndo,
    canRedo,
    saving,
    editingBlocked,
    error,
    errorSource,
    errorProblems,
    errorPreviewSource,
    notice,
    noticeTone,
    saveCount,
    setTab,
    setSceneView,
    selectScene,
    save,
    clearNotices,
    infoMock,
    startPreview,
    runtimeIssues,
  } = useEditor();

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      const state = useEditor.getState();
      if (state.tab !== "problems" && state.tab !== "export") return;
      setTab(prevTab === "problems" || prevTab === "export" ? "scenes" : prevTab);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setTab, prevTab]);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!isSaveShortcut(event)) return;
      event.preventDefault();
      if (!event.repeat) void saveFromKeyboard();
    };
    // Capture phase, as for Undo below: fields keep their keys to themselves.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (selectsWholeEditor(event)) event.preventDefault();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(watchFieldTyping, []);
  useEffect(watchColourWindows, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const action = historyShortcutAction(event);
      if (!action || historyTargetOf(event.target) === "field") return;
      const state = useEditor.getState();
      if (!state.snapshot || state.saving || state.editingBlocked) return;
      event.preventDefault();
      runHistoryKey(action, event.target);
    };
    // Capture phase: stage popovers stop keydown propagation, but global
    // history shortcuts must still work while their controls have focus.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "F6" || event.defaultPrevented) return;
      // A window over the editor keeps the focus inside.
      if (event.target instanceof Element && event.target.closest('[aria-modal="true"]')) return;
      const to = nextRegion(regionOf(document.activeElement), presentRegions(), event.shiftKey);
      if (to && focusRegion(to, useEditor.getState().visualSelectedId)) event.preventDefault();
    };
    // Capture phase: F6 leaves a field that is typed in, too.
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);

  useEffect(() => {
    // Keyboard paths between the stage, the strip, the panel and the top bar.
    // Bubble phase: menus, drags and typing take their keys first.
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented) return;
      const state = useEditor.getState();
      const selected = state.visualSelectedId;
      if (state.tab !== "scenes") return;
      const region = regionOf(event.target);
      if (event.key === "Escape") {
        const intent = escapeIn(region, selected !== null);
        if (intent === "clear") {
          event.preventDefault();
          state.setVisualSelectedId(null);
        } else if (intent === "back-to-stage" && focusStage(selected)) {
          event.preventDefault();
        }
        return;
      }
      if (event.key === "Tab" && event.shiftKey && region === "panel"
        && panelShiftTabBack(isFirstInPanel(event.target), selected !== null) && focusStage(selected)) {
        event.preventDefault();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const underWindow = useRef<{ tab: Tab; top: number } | null>(null);
  useEffect(() => {
    document.querySelector<HTMLElement>(".v2-panel .content")?.scrollTo({ top: 0 });
    // Export is a window over the section: closed, it leaves the page as it was.
    if (tab === "export") return;
    pageTo(underWindow.current?.tab === tab ? underWindow.current.top : 0);
    underWindow.current = null;
  }, [tab]);
  usePageMovesDrags();


  useEffect(() => {
    setExitSelected(false);
    setScenePanel(null);
    // «Открыть» on a scene chip's note asked for something in this scene.
    takePendingOpen(sceneId);
  }, [sceneId]);

  // Problems "Open this moment" on an answer (condition, no options) opens the
  // v2 panel that holds that field: the step choice or the scene's ending.
  const requestedStep = useEditor((state) => state.requestedStep);
  const requestedField = useEditor((state) => state.requestedField);
  useEffect(() => {
    if (!sceneId || !requestedField) return;
    const scene = useEditor.getState().snapshot?.project.scenes[sceneId];
    if (!scene) return;
    const stepIndex = requestedStep?.sceneId === sceneId ? requestedStep.step : null;
    const step = stepIndex != null ? scene.steps[stepIndex] : undefined;
    if (/^(?:options|options\[\d+\](?:\..*)?|exit\.options.*)$/.test(requestedField)) {
      if (step?.type === "choice") {
        useEditor.getState().setVisualSelectedId(null);
        setScenePanel("step");
        return;
      }
      if (scene.exit.type === "choice" && stepIndex == null) openEnding(sceneId);
      return;
    }
    // Any other step field lands in the selected step's panel; a line's words
    // open in the panel's text box, where its field lives.
    if (step && stepIndex != null) {
      useEditor.getState().setVisualSelectedId(null);
      setScenePanel("step");
      if (step.type === "line" && requestedField === "text") {
        useStage.setState({ lineText: step.id, lineTextReason: null, lineTextCaret: null });
      }
    }
  }, [sceneId, requestedStep, requestedField, setExitSelected]);

  // A successful save shows no banner: the status bar's "Saved" lights up for
  // about a second instead (#xxy9c2rp).
  const [savedFlash, setSavedFlash] = useState(false);
  useEffect(() => {
    if (saveCount === 0) return;
    setSavedFlash(true);
    const timer = window.setTimeout(() => setSavedFlash(false), 1000);
    return () => window.clearTimeout(timer);
  }, [saveCount]);

  useEffect(() => {
    if (tab !== "scenes") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || isEditableTarget(event.target)) return;
      if (event.key !== "PageUp" && event.key !== "PageDown") return;
      const state = useEditor.getState();
      const scene = state.sceneId ? state.snapshot?.project.scenes[state.sceneId] : undefined;
      if (!scene) return;
      const moments = groupSceneMoments(scene.steps, scene.exit);
      if (moments.length === 0) return;
      event.preventDefault();
      const exitOnly = Boolean(moments[moments.length - 1]?.exitOnly);
      const current = exitOnly && exitSelected ? moments.length - 1 : momentForStep(moments, getSceneStepIndex());
      const next = Math.min(moments.length - 1, Math.max(0, current + (event.key === "PageDown" ? 1 : -1)));
      setSceneStepIndex(stepForMoment(moments, next));
      setExitSelected(Boolean(moments[next]?.exitOnly));
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab, sceneView, sceneId, exitSelected]);

  useEffect(() => {
    let pointerHeld = false;
    const begin = () => {
      const state = useEditor.getState();
      if (!state.snapshot || state.saving || state.editingBlocked) return;
      pointerHeld = true;
      state.beginHistoryGroup();
    };
    const endPointer = () => {
      pointerHeld = false;
      useEditor.getState().endHistoryGroup();
    };
    const endFocus = () => {
      if (!pointerHeld) useEditor.getState().endHistoryGroup();
    };
    window.addEventListener("focusout", endFocus, true);
    window.addEventListener("pointerdown", begin, true);
    window.addEventListener("pointerup", endPointer, true);
    window.addEventListener("pointercancel", endPointer, true);
    return () => {
      window.removeEventListener("focusout", endFocus, true);
      window.removeEventListener("pointerdown", begin, true);
      window.removeEventListener("pointerup", endPointer, true);
      window.removeEventListener("pointercancel", endPointer, true);
    };
  }, []);

  useEffect(() => {
    const over = (event: DragEvent) => event.preventDefault();
    const drop = (event: DragEvent) => {
      event.preventDefault();
      const files = Array.from(event.dataTransfer?.files ?? []);
      if (files.length === 0) return;
      // Beside the stage, files go to the shelf as with its Import (QA minor).
      if (useEditor.getState().tab === "scenes") {
        void dropBesideStage(files);
        return;
      }
      setPendingDrop(files);
      setTab("library");
    };
    window.addEventListener("dragover", over);
    window.addEventListener("drop", drop);
    // The desktop app hands over dropped files itself: the stage and the
    // Characters shelf take their own; anywhere else on Scenes, the shelf.
    const stopNative = useEditor.getState().api.onFileDrag?.((event) => {
      if (event.type !== "drop" || useEditor.getState().tab !== "scenes" || !event.paths?.length) return;
      if (!dropLandsBesideStage(document.elementFromPoint(event.x, event.y), useStage.getState().shelfTab)) return;
      void dropBesideStage(event.paths);
    });
    return () => {
      window.removeEventListener("dragover", over);
      window.removeEventListener("drop", drop);
      stopNative?.();
    };
  }, [setTab]);

  const [stageEl, setStageEl] = useState<HTMLDivElement | null>(null);
  const [bannerSlot, setBannerSlot] = useState<HTMLDivElement | null>(null);
  const [stageNoteSlot, setStageNoteSlot] = useState<HTMLDivElement | null>(null);
  const [bannerRect, setBannerRect] = useState<{ left: number; top: number; width: number; maxHeight: number } | null>(null);
  const [sceneStep] = useSceneStepIndex();
  const [themeScreen, setThemeScreen] = useThemeScreen<PreviewScreenId>();
  useEffect(() => {
    if (tab !== "theme") return;
    const card = document.querySelector<HTMLElement>(`[data-testid="strip-card-${themeScreen}"]`);
    if (!card) return;
    const scroller = card.closest<HTMLElement>(".v2-strip-cards") ?? card.parentElement;
    const ensureVisible = () => {
      if (!scroller) return;
      const cardRect = card.getBoundingClientRect();
      const box = scroller.getBoundingClientRect();
      if (cardRect.left < box.left) scroller.scrollLeft -= box.left - cardRect.left;
      else if (cardRect.right > box.right) scroller.scrollLeft += cardRect.right - box.right;
      if (cardRect.top < box.top) scroller.scrollTop -= box.top - cardRect.top;
      else if (cardRect.bottom > box.bottom) scroller.scrollTop += cardRect.bottom - box.bottom;
    };
    const frame = window.requestAnimationFrame(ensureVisible);
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(ensureVisible);
    if (observer) {
      if (scroller) observer.observe(scroller);
      const strip = card.closest<HTMLElement>(".v2-strip");
      if (strip) observer.observe(strip);
      observer.observe(card);
    }
    window.addEventListener("resize", ensureVisible);
    return () => {
      window.cancelAnimationFrame(frame);
      observer?.disconnect();
      window.removeEventListener("resize", ensureVisible);
    };
  }, [tab, themeScreen]);
  const [themeGameState, setThemeGameState] = useThemeGameState<PreviewGameState>();

  const [fallbackScreen, setFallbackScreen] = useState<PreviewScreenId>("title");
  const [fallbackState, setFallbackState] = useState<PreviewGameState>("normal");
  const fallbackTheme = useMemo(() => themeForEditing(snapshot?.theme ?? null), [snapshot?.theme]);

  useEffect(() => {
    if (tab !== "library" || !pendingDrop) return;
    const files = pendingDrop;
    setPendingDrop(null);
    window.dispatchEvent(new CustomEvent("vn-assets-drop", { detail: files }));
  }, [tab, pendingDrop]);

  useEffect(() => { if (tab !== "problems") setProblemIssue(null); }, [tab]);

  const tutorialInfo = useEditor((state) => state.tutorialInfo);
  const tutorialPath = useEditor((state) => state.path);
  useEffect(() => () => stills.clear(), [tutorialPath]);
  const tutorialPanelOpen = useEditor((state) => state.tutorialPanelOpen);
  const tutorialDocked = Boolean(
    tutorialPanelOpen && tutorialInfo?.available && isTutorialProjectPath(tutorialPath, tutorialInfo),
  );
  if (!snapshot) return null;
  function runHistory(action: "undo" | "redo") {
    const active = document.activeElement;
    if (active instanceof HTMLElement && isEditableTarget(active)) active.blur();
    const state = useEditor.getState();
    if (action === "undo") state.undo();
    else state.redo();
  }
  const errorText = errorPreviewSource
    ? t(`preview.validation.${errorPreviewSource}` as Parameters<typeof t>[0])
    : error;
  const project = snapshot.project;
  const scenes = sceneListOrder(project).map((id) => project.scenes[id]).filter(Boolean);
  const allIssues = [...snapshot.issues, ...runtimeIssues];
  const problems = allIssues.length;
  useEffect(() => {
    const onProblem = (event: Event) => setProblemIssue(((event as CustomEvent<{ issue?: Issue | null }>).detail?.issue ?? null));
    window.addEventListener("vn-problem-select", onProblem);
    return () => window.removeEventListener("vn-problem-select", onProblem);
  }, []);
  useEffect(() => { if (problemIssue && !allIssues.some((issue: Issue) => issueKey(issue) === issueKey(problemIssue))) setProblemIssue(null); }, [allIssues, problemIssue]);

  const activeScene = sceneId ? project.scenes[sceneId] : undefined;
  function openOverlay(next: Tab) {
    if (next === "export" && tab !== "export") underWindow.current = { tab, top: pageTop() };
    if (tab !== "problems" && tab !== "export") setPrevTab(tab);
    setTab(next);
  }
  function closeOverlay() {
    setTab(prevTab === "problems" || prevTab === "export" ? "scenes" : prevTab);
  }
  const previewInTab = tab === "scenes" || tab === "theme" || tab === "problems";
  useEffect(() => {
    if (!stageEl) {
      setBannerRect(null);
      return;
    }
    const measure = () => {
      const rect = stageEl.getBoundingClientRect();
      if (rect.width <= 0 || rect.height <= 0) return;
      setBannerRect({
        left: rect.left + 8,
        // Of a narrow window's page the stage may be scrolled away: in view then.
        top: Math.max(rect.top, pageSpan()?.top ?? rect.top) + 8,
        width: Math.max(120, rect.width - 16),
        maxHeight: Math.max(96, rect.height / 2),
      });
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(stageEl);
    // A note above the stage moves it without changing its size.
    if (stageNoteSlot) observer.observe(stageNoteSlot);
    window.addEventListener("resize", measure);
    const still = onPageScroll(measure);
    return () => {
      still();
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [stageEl, stageNoteSlot, tab]);

  const sceneMarks = activeScene ? allIssues.filter((issue: Issue) => issue.scene === activeScene.id).flatMap((issue: Issue) => {
    const moments = groupSceneMoments(activeScene.steps, activeScene.exit);
    if (moments.length === 0) return [];
    const exitLike = issue.kind !== "unreachable_scene" && (issue.field.startsWith("exit") || (issue.step == null && issue.field !== "scene"));
    const moment = issue.kind === "unreachable_scene" ? 0 : exitLike || issue.step == null ? moments.length - 1 : Math.max(0, momentForStep(moments, issue.step));
    return [{ moment, severity: issue.severity as "error" | "warning" }];
  }) : [];
  const problemPresented = problemIssue ? presentIssue(problemIssue, locale) : null;
  const problemTarget = problemPresented?.action?.target;
  const missing = problemIssue ? missingKind(problemIssue, project) : null;
  const missingVisual = missing === "background" || missing === "character" || missing === "theme";
  const exitLike = problemIssue ? isExitIssue(problemIssue) : false;
  const soundMissing = missing === "sound";
  const fullBleed = tab === "library" || tab === "map";
  const sceneMoments = activeScene ? groupSceneMoments(activeScene.steps, activeScene.exit) : [];
  const hasExitOnly = Boolean(sceneMoments[sceneMoments.length - 1]?.exitOnly);
  const selectedMoment = hasExitOnly && exitSelected ? sceneMoments.length - 1 : momentForStep(sceneMoments, sceneStep);
  const playScene = activeScene ?? (project.meta.start_scene ? project.scenes[project.meta.start_scene] : undefined);
  // Names the moment Play starts at (the same rule as startPreview: only on Scenes).
  const playMoment = tab === "scenes" && activeScene ? playStart(activeScene, sceneStep, exitSelected).moment : null;
  const playLabel = playMoment
    ? t("shell.playFromHereAtMoment", { scene: playScene?.title ?? "", n: playMoment })
    : t("shell.playFromHereAt", { scene: playScene?.title ?? "" });
  function selectMoment(index: number) {
    const moment = sceneMoments[index];
    if (!moment) return;
    setSceneStepIndex(stepForMoment(sceneMoments, index));
    setExitSelected(Boolean(moment.exitOnly));
    setScenePanel(null);
  }
  /** A step card in "Show every step" opens that step's own settings. */
  function selectStepCard(index: number) {
    setSceneStepIndex(index);
    setExitSelected(false);
    if (stripMode === "steps" && tab === "scenes") {
      useEditor.getState().setVisualSelectedId(null);
      setScenePanel("step");
    }
  }
  return (
    <BannerSlotContext.Provider value={bannerSlot}>
    <StageNoteSlotContext.Provider value={stageNoteSlot}>
    <div className={`shell v2-shell${tutorialDocked ? " with-tutorial-panel" : ""}`} data-tab={tab}>
      <header className="topbar">
        <div>
          <ProjectMenu />
          {dirty && <span className="dirty" title={t("shell.unsavedTitle")}> ●</span>}
          {infoMock && <span className="badge">{t("app.mock")}</span>}
        </div>
        <label className="v2-scene-switch">
          <span className="v2-sr">{t("scene.title")}</span>
          <select aria-label={t("scene.title")} title={activeScene?.title} value={sceneId ?? ""} onChange={(e) => selectScene(e.target.value)}>
            {scenes.map((item) => <option key={item.id} value={item.id}>{item.title}</option>)}
          </select>
          {/* A select in WebKitGTK cuts a long name without "…": in a narrow window this lies over it. */}
          <span className="v2-scene-name" aria-hidden="true">{activeScene?.title}</span>
        </label>
        <div className="actions">
          <HelpMenu />
          <LanguageSwitch />
          <button
            data-testid="history-undo"
            disabled={!canUndo || saving || editingBlocked}
            className="topbar-icon"
            aria-label={t("shell.undo")}
            title={t("shell.undoTitle")}
            onClick={() => runHistory("undo")}
          >
            <img src="/icons/v2/undo-2.svg" alt="" aria-hidden="true" />
            <span>{t("shell.undo")}</span>
          </button>
          <button
            data-testid="history-redo"
            disabled={!canRedo || saving || editingBlocked}
            className="topbar-icon"
            aria-label={t("shell.redo")}
            title={t("shell.redoTitle")}
            onClick={() => runHistory("redo")}
          >
            <img src="/icons/v2/redo-2.svg" alt="" aria-hidden="true" />
            <span>{t("shell.redo")}</span>
          </button>
          <button
            className="primary"
            disabled={saveDisabled(saving, dirty) || editingBlocked}
            onClick={() => void save()}
          >
            {saving ? t("common.saving") : t("common.save")}
          </button>
          <button
            disabled={saving}
            title={playLabel}
            aria-label={playLabel}
            data-testid="play-from-here"
            onClick={() => void startPreview()}
          >
            {t("shell.playFromHere")}
          </button>
          <button
            className={tab === "export" ? "active" : ""}
            aria-label={t("shell.tab.export")}
            onClick={() => openOverlay("export")}
          >
            {t("shell.tab.export")}
          </button>
        </div>
      </header>

      <div
        className="v2-banners"
        style={bannerRect ? {
          left: bannerRect.left,
          top: bannerRect.top,
          width: bannerRect.width,
          maxWidth: "none",
          maxHeight: bannerRect.maxHeight,
          transform: "none",
        } : undefined}
      >
        <WindowRestartedNote />
        <RecoveryTooBigNote />
        <div className="v2-banner-slot" ref={setBannerSlot} />
        {error && (
          <StoreErrorBanner
            source={errorSource}
            text={errorPreviewSource ? errorText : errorSource ? null : error}
            action={errorProblems ? (
              <button
                type="button"
                className="small export-error-action"
                data-testid="error-banner-action"
                onClick={() => setTab("problems")}
              >
                {t("preview.openProblems")}
              </button>
            ) : undefined}
            onDismiss={clearNotices}
          />
        )}
        {notice && noticeTone === "info" && (
          <InfoNotice
            resetKey={notice}
            onExpire={() => {
              // Only the notice itself; never an error that appeared meanwhile.
              if (useEditor.getState().notice === notice) useEditor.setState({ notice: null, noticeKey: null });
            }}
          >
            {noticeKey ? t(noticeKey) : notice}{" "}
            <button onClick={clearNotices}>{t("common.dismiss")}</button>
          </InfoNotice>
        )}
        {notice && noticeTone === "error" && (
          <div className="notice notice-error" role="status">
            {noticeKey ? t(noticeKey) : notice}{" "}
            <button onClick={clearNotices}>{t("common.dismiss")}</button>
          </div>
        )}
      </div>

      <StageContext.Provider value={stageEl}>
        <div className={`body${fullBleed ? " v2-body-full" : ""}`}>
          <nav className="rail" aria-label={t("shell.tab.scenes")}>
            {TABS.map((item) => (
              <button
                key={item.id}
                className={tab === item.id ? "active" : ""}
                aria-label={t(item.labelKey)}
                title={t(item.labelKey)}
                aria-current={tab === item.id ? "page" : undefined}
                onClick={() => setTab(item.id)}
              >
                <img src={`/icons/v2/${TAB_ICONS[item.id]}.svg`} alt="" aria-hidden="true" />
                <span>{t(item.labelKey)}</span>
              </button>
            ))}
            <button
              type="button"
              className={`v2-rail-problems${tab === "problems" ? " active" : ""}`}
              aria-label={t("shell.tab.problems")}
              title={t("shell.tab.problems")}
              onClick={() => openOverlay("problems")}
            >
              <img src="/icons/v2/triangle-alert.svg" alt="" aria-hidden="true" />
              <span>{t("shell.tab.problems")}</span>
              {problems > 0 && <i className={`v2-rail-count of-${problemTone(allIssues)}`} data-testid="rail-problems-count">{problems}</i>}
            </button>
          </nav>

          <BrokenBoundary place={tab}>
          <BreakHere place={tab} />
          {fullBleed ? (
            <div className={`v2-full-surface${tab === "library" ? " v2-library-surface" : " v2-map-surface"}`} data-testid="v2-full-surface">
              {tab === "library" ? <LibraryScreen /> : <GraphView />}
            </div>
          ) : (
            <>
              <section className="v2-center">
                <div className="v2-stage-note-slot" ref={setStageNoteSlot} />
                <div className={`v2-stage${previewInTab ? "" : " v2-stage-fallback"}`} ref={setStageEl} data-testid="v2-stage">
                  {tab === "problems" && problemIssue && missingVisual && (
                    <div className="v2-stage-problem" data-testid="stage-problem">
                      <strong>{problemIssue.kind === "insert_missing_asset" ? t("problems.stage.insertMissing") : missing === "character" ? t("problems.stage.characterMissing") : missing === "theme" ? t("problems.stage.themeMissing") : t("problems.stage.backgroundMissing")}</strong>
                      {(() => { const params = (problemIssue.params ?? {}) as Record<string, unknown>; const raw = params.asset ?? params.file ?? params.path ?? params.image; return typeof raw === "string" && raw ? <span className="v2-stage-problem-file">{raw.split("/").pop() ?? raw}</span> : null; })()}
                      {problemTarget && targetIsFixable(problemTarget) && <button type="button" className="v2-repair primary" onClick={() => navigateToTarget(problemTarget, {})}>{targetActionLabel(problemTarget, locale)}</button>}
                    </div>
                  )}
                  {tab === "problems" && problemIssue && !missingVisual && (soundMissing || exitLike || !problemTarget || (problemTarget.kind !== "story_field" && problemTarget.kind !== "story_scene")) && (
                    <div className="v2-stage-problem plain" data-testid="stage-problem"><p>{soundMissing ? t("problems.stage.soundMissing") : problemPresented?.message}</p></div>
                  )}
                  {tab === "problems" && (!problemIssue || (!missingVisual && !soundMissing && !exitLike && problemTarget && (problemTarget.kind === "story_field" || problemTarget.kind === "story_scene"))) && activeScene && <StepPreview scene={activeScene} step={activeScene.steps[sceneStep]} stepIndex={sceneStep} />}
                  {!previewInTab && snapshot && (
                    <ScreenPreview
                      theme={fallbackTheme}
                      screen={fallbackScreen}
                      gameState={fallbackState}
                      onScreen={setFallbackScreen}
                      onGameState={setFallbackState}
                      hideScreenPicker
                    />
                  )}
                </div>
                <div className="v2-strip" data-testid="v2-strip" aria-label={tab === "scenes" ? t("scene.steps") : undefined}>
                  {(tab === "scenes" || tab === "problems") && activeScene ? (
                    <MomentStrip
                      scene={activeScene}
                      project={project}
                      selectedStep={sceneStep}
                      selectedMoment={tab === "problems" ? undefined : selectedMoment}
                      marks={sceneMarks}
                      mode={stripMode}
                      onSelectStep={selectStepCard}
                      onSelectMoment={selectMoment}
                      onSelectEnding={tab === "scenes" ? () => openEnding(activeScene.id) : undefined}
                      onMoveStep={tab === "scenes" ? (from, to) => moveStepCard(activeScene.id, from, to) : undefined}
                      onDuplicateStep={tab === "scenes" ? (index) => duplicateStepCard(activeScene.id, index, true) : undefined}
                      onDeleteStep={tab === "scenes" ? (index) => deleteStepCard(activeScene.id, index, true) : undefined}
                      onSelectScene={(id) => { selectScene(id); setSceneView("editor"); }}
                      onInsert={(index, type) => {
                        useEditor.getState().insertStep(activeScene.id, index, type);
                        setSceneStepIndex(index);
                        setExitSelected(false);
                        // A new line is typed on the stage straight away (QA F11),
                        // a new choice in its first answer (QA P2-8); any other
                        // new step opens its settings (QA M5).
                        const added = useEditor.getState().snapshot?.project.scenes[activeScene.id]?.steps[index];
                        const next = afterInsert(added);
                        if (next === "type") useStage.setState({ typeNew: added!.id });
                        if (next === "answer") {
                          // Making the choice and replacing its word are two Undo steps.
                          useEditor.getState().endHistoryGroup();
                          useStage.setState({ typeAsk: { scene: activeScene.id, stepId: added!.id, answer: 0, fresh: true } });
                        }
                        if (next === "panel") {
                          useEditor.getState().setVisualSelectedId(null);
                          setScenePanel("step");
                          // A new camera opens its frame on the stage at once (F7).
                          if (added?.type === "camera") openEffect({ stepId: added.id, kind: "camera" });
                        }
                      }}
                      onMode={(next) => {
                        setStripMode(next);
                        if (next === "moments") setScenePanel(null);
                      }}
                    />
                  ) : tab === "theme" || tab === "scenes" ? (
                    <>
                      <ScreenCards
                        selected={themeScreen}
                        state={themeGameState}
                        label={screenPrefix}
                        onSelect={setThemeScreen}
                        testIds
                      />
                      {tab === "theme" && <GameWindowSwitch />}
                      {tab === "theme" && themeScreen === "game" && (
                        <div className="v2-strip-with" data-testid="show-it-with">
                          <span>{t("shell.showItWith")}</span>
                          {(["normal", "choice", "end", "no_quicksave", "empty_backlog", "nothing_to_skip", "toast"] as PreviewGameState[]).map((state) => (
                            <button
                              key={state}
                              type="button"
                              className={themeGameState === state ? "v2-strip-card active" : "v2-strip-card"}
                              data-testid={`show-with-${state}`}
                              onClick={() => setThemeGameState(state)}
                            >
                              <b>{t(("preview.state." + state) as Parameters<typeof t>[0])}</b>
                            </button>
                          ))}
                        </div>
                      )}
                    </>
                  ) : (
                    <ScreenCards
                      selected={fallbackScreen}
                      state={fallbackState}
                      label={screenPrefix}
                      onSelect={setFallbackScreen}
                    />
                  )}
                </div>
              </section>

              <aside className="v2-panel" data-testid="v2-panel">
                <main className="content">
                  {tab === "scenes" && <SceneEditor />}
                  {tab === "project" && <ProjectScreen />}
                  {tab === "theme" && <ThemeScreen />}
                  {tab === "problems" && <ProblemsPanel onClose={closeOverlay} />}
                </main>
                <TutorialPanel />
              </aside>
            </>
          )}
          </BrokenBoundary>
        </div>
      </StageContext.Provider>

      <footer className="status">
        <span>{tp("problems.count", allIssues.length)}</span>
        <span
          role="status"
          data-testid="save-status"
          className={`v2-save-status${savedFlash && !saving && !dirty ? " flash" : ""}`}
        >
          {saving ? t("common.saving") : dirty ? t("common.unsaved") : t("common.saved")}
        </span>
      </footer>

      <div className={`v2-export-backdrop${tab === "export" ? "" : " hidden"}`} data-testid="export-backdrop" onMouseDown={(event) => { if (event.target === event.currentTarget) closeOverlay(); }}>
        <div className="v2-window v2-export-window">
          <ExportScreen active={tab === "export"} onClose={closeOverlay} />
        </div>
      </div>
    </div>
    </StageNoteSlotContext.Provider>
    </BannerSlotContext.Provider>
  );
}
