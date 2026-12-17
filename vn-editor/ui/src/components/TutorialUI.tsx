import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";
import { completedSteps, sameProgress } from "../tutorial/detection";
import { isTutorialProjectPath, TUTORIAL_STEP_IDS, type TutorialStepId } from "../tutorial/types";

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
      openTutorialField("welcome", "intro_line", "text");
      break;
    case "add_choice":
      openTutorialField("workshop", "branch", "options[0].label");
      break;
    case "swap_background":
      openTutorialField("welcome", "bg", "asset");
      break;
    case "change_box_colour":
    case "move_quick_bar":
      state.requestThemeView({ workspace: "design", previewScreen: "game" });
      break;
    case "apply_style":
      state.requestThemeView({ workspace: "styles", previewScreen: "game" });
      break;
    case "press_play":
      state.setTab("scenes");
      void state.startPreview();
      break;
    case "export_web":
      state.setTab("export");
      break;
  }
}

function openTutorialField(sceneId: string, stepId: string, field: string) {
  useEditor.getState().focusTutorialStep(sceneId, stepId);
  window.setTimeout(() => {
    const state = useEditor.getState();
    state.selectScene(sceneId);
    useEditor.setState({ requestedField: field });
  }, 140);
  window.setTimeout(() => {
    const root = document.querySelector(".inspector");
    let target = root?.querySelector<HTMLElement>(`[data-issue-field="${field}"]`) ?? root?.querySelector<HTMLElement>("input, textarea, select");
    if (target && !target.matches("input, textarea, select, button, [contenteditable='true']")) {
      target = target.querySelector<HTMLElement>("input, textarea, select, button") ?? target;
    }
    if (target) {
      target.scrollIntoView({ block: "center" });
      target.focus();
      target.classList.add("issue-focus");
      window.setTimeout(() => target.classList.remove("issue-focus"), 1600);
    }
  }, 300);
}

function stepTitle(step: TutorialStepId): string {
  return t(`tutorial.step.${step}` as Parameters<typeof t>[0]);
}

function stepHint(step: TutorialStepId): string {
  return t(`tutorial.hint.${step}` as Parameters<typeof t>[0]);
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
  useEffect(() => {
    if (!open) return;
    const el = document.querySelector<HTMLElement>(".tutorial-steps li.active");
    el?.scrollIntoView({ block: "nearest" });
  }, [open, active]);
  if (!info?.available || !isTutorialProjectPath(path, info)) return null;
  const doneEarly = info.completed.filter((id) => TUTORIAL_STEP_IDS.includes(id));
  if (!open) {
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
    <aside className="tutorial-panel" aria-label={t("tutorial.panel")} data-testid="tutorial-panel">
      <div className="tutorial-head">
        <strong>{t("tutorial.title")}</strong>
        <span className="tutorial-progress" data-testid="tutorial-progress" data-done={done.length}>{done.length >= TUTORIAL_STEP_IDS.length ? t("tutorial.allDone") : t("tutorial.of", { done: done.length, total: TUTORIAL_STEP_IDS.length })}</span>
        <button type="button" className="small" data-testid="tutorial-collapse" aria-label={t("tutorial.collapse")} onClick={() => setOpen(false)}>⌄</button>
      </div>
      {updated && <p className="notice tutorial-updated" data-testid="tutorial-updated">{t("tutorial.updated")}</p>}
      <ol className="tutorial-steps">
        {TUTORIAL_STEP_IDS.map((step) => {
          const isDone = done.includes(step);
          const isActive = active === step;
          const wholeGame = step === "change_box_colour" || step === "apply_style" || step === "press_play" || step === "export_web";
          return (
            <li key={step} data-testid={`tutorial-step-${step}`} data-done={isDone ? "1" : "0"} className={isActive ? "active" : ""}>
              <button type="button" className="tutorial-step" aria-expanded={isActive} onClick={() => { setActive(step); runStepAction(step); }}>
                <span className="tutorial-check" aria-hidden="true">{isDone ? "✓" : "○"}</span>
                <strong>{stepTitle(step)}</strong>
              </button>
              {isActive && (
                <div className="tutorial-task-open">
                  <p className="muted">{stepHint(step)}</p>
                  <button type="button" className={`small tutorial-show ${wholeGame ? "whole-game" : "this-moment"}`} data-testid={`tutorial-show-${step}`} onClick={() => runStepAction(step)}>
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
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        {t("help.button")}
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
