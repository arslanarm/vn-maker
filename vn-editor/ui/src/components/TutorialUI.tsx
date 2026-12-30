import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";
import { completedSteps, sameProgress } from "../tutorial/detection";
import { isTutorialProjectPath, TUTORIAL_STEP_IDS, type TutorialStepId } from "../tutorial/types";
import { groupMoments, momentForStep, stepForMoment } from "../scene/moments";
import { setScenePanel } from "../v2/stage";
import type { TypeAsk } from "../visual/stageAsk";
import { openEffect, useStage } from "../visual/stageSession";
import { revealShift, usePageScrolls } from "../visual/pageScroll";

export function TutorialController() {
  const { locale } = useI18n();
  const snapshot = useEditor((state) => state.snapshot);
  const path = useEditor((state) => state.path);
  const info = useEditor((state) => state.tutorialInfo);
  const refreshTutorial = useEditor((state) => state.refreshTutorial);
  const syncTutorialProgress = useEditor((state) => state.syncTutorialProgress);

  useEffect(() => {
    void refreshTutorial();
  }, [locale, refreshTutorial]);

  useEffect(() => {
    if (!snapshot || !info?.available || !info.baseline) return;
    if (!isTutorialProjectPath(path, info)) return;
    const done = completedSteps({
      project: snapshot.project,
      theme: snapshot.theme,
      issues: snapshot.issues,
      baseline: info.baseline,
      styleFloor: info.style_floor,
      previous: info.completed,
    });
    if (!sameProgress(done, info.completed)) void syncTutorialProgress(done, info.style_floor);
  }, [snapshot, path, info, syncTutorialProgress]);

  return null;
}

function runStepAction(step: TutorialStepId) {
  const state = useEditor.getState();
  switch (step) {
    case "change_line":
      // Typing on the stage's line, after its last letter (QA M1).
      showOnStage("welcome", "intro_line", { scene: "welcome", stepId: "intro_line", answer: null });
      break;
    case "add_choice": {
      // The choice's last answer is typed on the stage: Enter adds the next.
      const choice = state.snapshot?.project.scenes.workshop?.steps.find((item) => item.id === "branch");
      const last = choice?.type === "choice" ? Math.max(0, choice.options.length - 1) : 0;
      showOnStage("workshop", "branch", { scene: "workshop", stepId: "branch", answer: last });
      break;
    }
    case "swap_background": {
      // The background's moment, shown as its card shows it, with nothing
      // selected: the shelf's pictures.
      const steps = state.snapshot?.project.scenes.welcome?.steps ?? [];
      const moments = groupMoments(steps);
      const at = stepForMoment(moments, momentForStep(moments, Math.max(0, steps.findIndex((item) => item.id === "bg"))));
      showOnStage("welcome", steps[at]?.id ?? "bg", null);
      useStage.setState({ shelfTab: "pictures" });
      break;
    }
    case "change_box_colour":
      // The dialogue box is selected at once, as T1–T3 show their thing:
      // only the colour is left to pick.
      state.requestThemeView({ workspace: "design", previewScreen: "game" });
      state.setVisualSelectedId("game.dialogue.box");
      break;
    case "move_quick_bar":
      state.requestThemeView({ workspace: "design", previewScreen: "game" });
      break;
    case "apply_style":
      state.requestThemeView({ workspace: "styles", previewScreen: "game" });
      break;
    case "press_play":
      // Points at Play: the task is done when the author presses it (QA M1).
      state.setTab("scenes");
      requestAnimationFrame(() => pointAt('[data-testid="play-from-here"]'));
      break;
    case "export_web":
      state.setTab("export");
      break;
  }
}

/** Focuses a control and flashes it, as a jump from Problems does. */
function pointAt(selector: string) {
  const target = document.querySelector<HTMLElement>(selector);
  if (!target) return;
  target.focus();
  target.classList.add("issue-focus");
  window.setTimeout(() => target.classList.remove("issue-focus"), 1600);
}

function showOnStage(sceneId: string, stepId: string, ask: TypeAsk | null) {
  const state = useEditor.getState();
  state.setVisualSelectedId(null);
  openEffect(null);
  setScenePanel(null);
  state.focusTutorialStep(sceneId, stepId, null);
  useStage.setState({ typeAsk: ask });
}

function stepTitle(step: TutorialStepId): string {
  return t(`tutorial.step.${step}` as Parameters<typeof t>[0]);
}

function stepHint(step: TutorialStepId): string {
  return t(`tutorial.hint.${step}` as Parameters<typeof t>[0], { button: t("visual.applyStyle") });
}

function progressLine(done: number, total: number): string {
  return done >= total ? t("tutorial.allDone") : t("tutorial.progress", { done, total });
}

export function TutorialPanel() {
  useI18n();
  const info = useEditor((state) => state.tutorialInfo);
  const path = useEditor((state) => state.path);
  const open = useEditor((state) => state.tutorialPanelOpen);
  const setOpen = useEditor((state) => state.setTutorialPanelOpen);
  const setConfirm = useEditor((state) => state.setTutorialResetConfirm);
  // On a narrow window's page one row of it stays in view; the list on request.
  const narrow = usePageScrolls();
  const [listOpen, setListOpen] = useState(false);
  const row = narrow && !listOpen;
  const doneIds = info?.completed.filter((id) => TUTORIAL_STEP_IDS.includes(id)) ?? [];
  const [active, setActive] = useState<TutorialStepId | null>(() => TUTORIAL_STEP_IDS.find((id) => !doneIds.includes(id)) ?? TUTORIAL_STEP_IDS[0]);
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (!open) return;
      const target = event.target as HTMLElement | null;
      if (target?.closest?.(".tutorial-panel")) return;
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  // The current task is the first one not done: it moves on as tasks get done.
  const current = TUTORIAL_STEP_IDS.find((id) => !doneIds.includes(id)) ?? null;
  useEffect(() => {
    if (current) setActive(current);
  }, [current]);
  useEffect(() => {
    if (!open && !narrow) return;
    const el = document.querySelector<HTMLElement>(".tutorial-steps li.active");
    const panel = el?.closest<HTMLElement>(".tutorial-panel");
    if (!el || !panel || !narrow) {
      el?.scrollIntoView({ block: "nearest" });
      return;
    }
    // Only the list moves, not the page to it.
    const list = el.parentElement!;
    list.scrollTop += revealShift(el.getBoundingClientRect(), list.getBoundingClientRect());
  }, [open, narrow, listOpen, active]);
  if (!info?.available || !isTutorialProjectPath(path, info)) return null;
  const doneEarly = info.completed.filter((id) => TUTORIAL_STEP_IDS.includes(id));
  if (!open && !narrow) {
    return (
      <button
        type="button"
        className="tutorial-expand"
        data-testid="tutorial-expand"
        onClick={() => setOpen(true)}
      >
        {t("tutorial.title")} · {t("tutorial.of", { done: doneEarly.length, total: TUTORIAL_STEP_IDS.length })} · ⌄
      </button>
    );
  }
  const done = info.completed.filter((id) => TUTORIAL_STEP_IDS.includes(id));
  const updated = Boolean((info as { updated?: boolean; outdated?: boolean }).updated || (info as { outdated?: boolean }).outdated);
  return (
    <aside className={`tutorial-panel${row ? " one-row" : ""}`} aria-label={t("tutorial.panel")} data-testid="tutorial-panel">
      <div className="tutorial-head">
        <strong>{t("tutorial.title")}<span aria-hidden="true">{"\u00a0·\u00a0"}</span></strong>
        <span className="tutorial-progress" data-testid="tutorial-progress" data-done={done.length}>{done.length >= TUTORIAL_STEP_IDS.length ? t("tutorial.allDone") : t("tutorial.of", { done: done.length, total: TUTORIAL_STEP_IDS.length })}</span>
        {row && current && (
          <>
            <span className="tutorial-now">{stepTitle(current)}</span>
            <button type="button" className="small tutorial-show" data-testid={`tutorial-show-${current}`} onClick={() => runStepAction(current)}>
              {t("tutorial.showMe")}
            </button>
          </>
        )}
        {narrow
          ? <button type="button" className="small tutorial-fold" data-testid="tutorial-fold" aria-expanded={listOpen} aria-label={t(listOpen ? "tutorial.collapse" : "tutorial.expand")} onClick={() => setListOpen(!listOpen)}>{listOpen ? "⌄" : "⌃"}</button>
          : <button type="button" className="small" data-testid="tutorial-collapse" aria-label={t("tutorial.collapse")} onClick={() => setOpen(false)}>⌄</button>}
      </div>
      {!row && <>
      {updated && <p className="notice tutorial-updated" data-testid="tutorial-updated">{t("tutorial.updated")}</p>}
      <ol className="tutorial-steps">
        {TUTORIAL_STEP_IDS.map((step) => {
          const isDone = done.includes(step);
          const isActive = active === step;
          const wholeGame = step === "change_box_colour" || step === "apply_style" || step === "press_play" || step === "export_web";
          return (
            <li key={step} data-testid={`tutorial-step-${step}`} data-done={isDone ? "1" : "0"} className={isActive ? "active" : ""}>
              {/* The title only opens the task; "Show me" does it (QA M1). */}
              <button type="button" className="tutorial-step" aria-expanded={isActive} onClick={() => setActive(step)}>
                <span className="tutorial-check" aria-hidden="true">{isDone ? "✓" : "○"}</span>
                <strong>{stepTitle(step)}</strong>
              </button>
              {isActive && (
                <div className="tutorial-task-open">
                  <p className="muted">{stepHint(step)}</p>
                  <button type="button" className={`small tutorial-show ${wholeGame ? "whole-game" : "this-moment"}`} data-testid={`tutorial-show-${step}`} onClick={() => { setListOpen(false); runStepAction(step); }}>
                    {t("tutorial.showMe")}
                  </button>
                </div>
              )}
            </li>
          );
        })}
      </ol>
      <button
        type="button"
        className="small tutorial-reset"
        data-testid="tutorial-reset"
        onClick={() => setConfirm(true)}
      >
        {t("tutorial.reset")}
      </button>
      </>}
    </aside>
  );
}

export function TutorialResetDialog() {
  useI18n();
  const open = useEditor((state) => state.tutorialResetConfirm);
  const setConfirm = useEditor((state) => state.setTutorialResetConfirm);
  const resetTutorial = useEditor((state) => state.resetTutorial);
  const resetRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    const frame = window.requestAnimationFrame(() => resetRef.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setConfirm(false);
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, setConfirm]);
  if (!open) return null;
  return (
    <div className="modal" role="presentation">
      <div className="panel tutorial-reset-dialog" role="dialog" aria-modal="true" aria-label={t("tutorial.reset")} data-testid="tutorial-reset-dialog">
        <h3 style={{ margin: 0 }}>{t("tutorial.reset")}</h3>
        <p>{t("tutorial.resetConfirm")}</p>
        <div className="row spread">
          <button type="button" className="small" data-testid="tutorial-reset-cancel" onClick={() => setConfirm(false)}>
            {t("common.cancel")}
          </button>
          <button
            ref={resetRef}
            type="button"
            className="primary small"
            data-testid="tutorial-reset-confirm"
            onClick={() => void resetTutorial()}
          >
            {t("tutorial.resetConfirmButton")}
          </button>
        </div>
      </div>
    </div>
  );
}

export function HelpMenu() {
  useI18n();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const info = useEditor((state) => state.tutorialInfo);
  const path = useEditor((state) => state.path);
  const startTutorial = useEditor((state) => state.startTutorial);
  const openExample = useEditor((state) => state.openExample);
  const setConfirm = useEditor((state) => state.setTutorialResetConfirm);
  const active = Boolean(info?.available && isTutorialProjectPath(path, info));
  const done = info?.completed?.filter((id) => TUTORIAL_STEP_IDS.includes(id)) ?? [];
  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      setOpen(false);
    };
    const onPointer = (event: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [open]);
  return (
    <div className="help-menu-wrap" ref={rootRef}>
      <button
        type="button"
        data-testid="help-button"
        className="topbar-icon"
        aria-label={t("help.button")}
        title={t("help.button")}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <img src="/icons/v2/circle-help.svg" alt="" aria-hidden="true" />
        <span>{t("help.button")}</span>
      </button>
      {open && (
        <div className="panel help-menu" role="dialog" aria-label={t("help.title")} data-testid="help-menu">
          <strong>{t("help.title")}</strong>
          <button
            type="button"
            className="small"
            data-testid="help-open-tutorial"
            onClick={() => {
              setOpen(false);
              void startTutorial();
            }}
          >
            {t("tutorial.open")}
          </button>
          <button
            type="button"
            className="small"
            data-testid="help-reset-tutorial"
            onClick={() => {
              setOpen(false);
              setConfirm(true);
            }}
          >
            {t("tutorial.reset")}
          </button>
          <button
            type="button"
            className="small"
            data-testid="help-open-example"
            onClick={() => {
              setOpen(false);
              void openExample();
            }}
          >
            {t("welcome.openExample")}
          </button>
          {active && (
            <div className="help-checklist" data-testid="help-checklist">
              <p className="muted">{progressLine(done.length, TUTORIAL_STEP_IDS.length)}</p>
              <ul>
                {TUTORIAL_STEP_IDS.map((step) => (
                  <li key={step}>
                    <button
                      type="button"
                      className="link"
                      data-testid={`help-step-${step}`}
                      onClick={() => {
                        setOpen(false);
                        runStepAction(step);
                      }}
                    >
                      {done.includes(step) ? "✓ " : "○ "}
                      {stepTitle(step)}
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
