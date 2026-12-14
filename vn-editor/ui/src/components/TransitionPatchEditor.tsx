import { useEffect, useMemo, useRef, useState } from "react";
import { t } from "../i18n";
import {
  cleanTransitionPatch,
  pruneTransitionPatch,
  TRANSITION_CONTEXTS,
  TRANSITION_KIND_LABEL_KEYS,
  updateTransitionPatch,
  validateTransitionPatch,
  type ResolvedTransition,
  type TransitionContext,
  type TransitionPatch,
  type TransitionProblem,
} from "../scene/transitions";

const EASING_OPTIONS = ["linear", "ease_in", "ease_out", "ease_in_out"] as const;
const HORIZONTAL_DIRECTIONS = ["left", "right", "up", "down"] as const;
const ZOOM_DIRECTIONS = ["in", "out"] as const;
const PHASES = ["out_in", "in"] as const;

export function easingLabelKey(value: string): Parameters<typeof t>[0] {
  return (value === "linear"
    ? "easing.linear"
    : value === "ease_in"
      ? "easing.ease_in"
      : value === "ease_out"
        ? "easing.ease_out"
        : "easing.ease_in_out") as Parameters<typeof t>[0];
}

function directionLabelKey(value: string): Parameters<typeof t>[0] {
  return `transition.direction.${value}` as Parameters<typeof t>[0];
}

function easingProgress(value: string, tValue: number): number {
  const x = Math.max(0, Math.min(1, tValue));
  if (value === "linear") return x;
  if (value === "ease_in") return x * x * x;
  if (value === "ease_out") return 1 - Math.pow(1 - x, 3);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function TransitionThumb({
  kind,
  duration,
  easing,
  color,
  direction,
  fullFrame,
  reduced,
}: {
  kind: string;
  duration: number;
  easing: string;
  color: string;
  direction: string | null;
  fullFrame: boolean;
  reduced: boolean;
}) {
  const [progress, setProgress] = useState(1);
  const raf = useRef<number | null>(null);
  useEffect(() => {
    if (reduced || kind === "none" || duration <= 0) {
      setProgress(1);
      return;
    }
    const speed = Math.max(0.4, Math.min(3, duration / 500));
    const start = performance.now();
    const tick = (now: number) => {
      const cycleMs = (duration + 450) / speed;
      const local = ((now - start) % cycleMs) / (duration / speed);
      setProgress(Math.max(0, Math.min(1, local)));
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current != null) cancelAnimationFrame(raf.current);
    };
  }, [kind, duration, reduced]);
  const k = easingProgress(easing, progress);
  const fadeOut = Math.max(0, 1 - k * 2);
  const fadeIn = Math.min(1, Math.max(0, k * 2 - 1));
  const offset = (1 - k) * 100;
  const translate = kind === "slide" || kind === "push" ? offset : 0;
  const fromLeft = direction === "left" || direction == null;
  const fromRight = direction === "right";
  const fromUp = direction === "up";
  const fromDown = direction === "down";
  const tx = fromLeft ? -translate : fromRight ? translate : 0;
  const ty = fromUp ? -translate : fromDown ? translate : 0;
  const scale = kind === "zoom" || kind === "fade_zoom"
    ? (direction === "out" ? 1.08 + (1 - k) * 0.08 : 0.92 + k * 0.08)
    : 1;
  const incomingOpacity = kind === "fade" && fullFrame
    ? fadeIn
    : kind === "fade" || kind === "dissolve" || kind === "fade_zoom"
      ? k
      : 1;
  const outgoingOpacity = kind === "fade" && fullFrame ? fadeOut : kind === "dissolve" || kind === "push" || kind === "slide" ? 1 : 0;
  const clip = kind === "wipe" ? `inset(0 ${Math.max(0, 100 - k * 100)}% 0 0)` : undefined;
  const transitionColor = kind === "fade" && fullFrame && color ? color : "#7896d2";
  return (
    <div className="transition-thumb" data-testid="transition-thumb" data-kind={kind} aria-hidden="true">
      <div className="transition-thumb-old" style={{ opacity: outgoingOpacity, transform: kind === "push" ? `translate(${-tx * 0.5}%, ${-ty * 0.5}%)` : undefined }} />
      <div
        className="transition-thumb-new"
        style={{
          opacity: incomingOpacity,
          transform: `translate(${tx}%, ${ty}%) scale(${scale})`,
          clipPath: clip,
          background: fullFrame && kind === "fade" ? transitionColor : undefined,
        }}
      />
      <span className="transition-thumb-label">{kind === "none" ? "—" : `${kind} · ${Math.round(duration)} ms`}</span>
    </div>
  );
}

/**
 * Shared Transition patch picker: kind writes only `{ kind }`; every other
 * field inherits from resolved core defaults until edited explicitly and can
 * be reset. Used for insert/step/scene/option transitions.
 */
export function TransitionPatchEditor({
  value,
  inherited,
  onChange,
  context = "insert",
  field = "transition",
  showThumbnail = true,
  mode = "full",
}: {
  value: TransitionPatch | null | undefined;
  inherited: ResolvedTransition;
  onChange: (patch: TransitionPatch | null) => void;
  context?: TransitionContext;
  field?: string;
  showThumbnail?: boolean;
  /** `compact` hides thumbnail and inherit hint (scene properties). */
  mode?: "full" | "compact";
}) {
  const info = TRANSITION_CONTEXTS[context];
  const patch = value ?? null;
  const kind = patch?.kind ?? "";
  const [problems, setProblems] = useState<TransitionProblem[]>([]);
  const reduced = useMemo(
    () =>
      typeof window !== "undefined" && typeof window.matchMedia === "function"
        ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
        : false,
    [],
  );
  useEffect(() => {
    let cancelled = false;
    if (!patch) {
      setProblems([]);
      return;
    }
    void validateTransitionPatch(patch, context)
      .then((next) => {
        if (!cancelled) setProblems(next);
      })
      .catch(() => {
        if (!cancelled) setProblems([]);
      });
    return () => {
      cancelled = true;
    };
  }, [patch, context]);

  const inheritedEasingLabel = t(easingLabelKey(inherited.easing));
  const effectiveKind = patch?.kind ?? inherited.kind;
  const isDirectional = effectiveKind === "slide" || effectiveKind === "push" || effectiveKind === "wipe";
  const isZoom = effectiveKind === "zoom" || effectiveKind === "fade_zoom";
  const showColorPhase = info.fullFrame && effectiveKind === "fade";
  const effectiveColor = patch?.color ?? inherited.color ?? "#000000";
  const effectiveDirection = patch?.direction ?? inherited.direction ?? "";
  const effectivePhase = patch?.phase ?? inherited.phase ?? "out_in";
  const effectiveDuration = patch?.duration_ms ?? inherited.duration_ms;
  const effectiveEasing = patch?.easing ?? inherited.easing;

  function changeKind(next: string) {
    if (!next) {
      // Inheriting the kind clears only `kind`; other explicit fields stay.
      const nextPatch = updateTransitionPatch(patch ?? null, { kind: undefined });
      onChange(Object.keys(nextPatch).length > 0 ? nextPatch : null);
      return;
    }
    onChange(pruneTransitionPatch(patch ?? null, next, context));
  }
  function update(changes: Partial<TransitionPatch>) {
    const nextPatch = updateTransitionPatch(patch ?? null, changes);
    onChange(Object.keys(nextPatch).length > 0 ? nextPatch : null);
  }

  return (
    <div className="insert-transition" data-testid="transition-patch-editor" data-context={context}>
      {showThumbnail && (
        <TransitionThumb
          kind={effectiveKind}
          duration={effectiveDuration}
          easing={effectiveEasing}
          color={effectiveColor}
          direction={effectiveDirection || null}
          fullFrame={info.fullFrame}
          reduced={reduced}
        />
      )}
      <label>
        {t("scene.transitionKind")}
        <select
          aria-label={t("scene.transitionKind")}
          data-issue-field={field}
          value={kind}
          onChange={(event) => changeKind(event.target.value)}
        >
          <option value="">{t("scene.transitionInherit")}</option>
          {info.allowedKinds.map((item) => (
            <option key={item} value={item}>
              {t((TRANSITION_KIND_LABEL_KEYS[item] ?? "scene.transitionKind") as Parameters<typeof t>[0])}
            </option>
          ))}
        </select>
      </label>
      {mode === "full" && (
        <p className="muted" data-testid="transition-inherited">
          {t("scene.transitionInheritedFull", {
            kind: t((TRANSITION_KIND_LABEL_KEYS[inherited.kind] ?? "scene.transitionNone") as Parameters<typeof t>[0]),
            duration: inherited.duration_ms,
            easing: inheritedEasingLabel,
          })}
        </p>
      )}
      <>
          {(isDirectional || isZoom) && (
            <label>
              {t("scene.transitionDirection")}
              <div className="row">
                <select
                  aria-label={t("scene.transitionDirection")}
                  value={patch?.direction ?? ""}
                  onChange={(event) =>
                    update({ direction: event.target.value === "" ? undefined : event.target.value })
                  }
                >
                  <option value="">
                    {t("scene.transitionInheritValue", {
                      value: effectiveDirection ? t(directionLabelKey(effectiveDirection)) : t("common.none"),
                    })}
                  </option>
                  {(isZoom ? ZOOM_DIRECTIONS : HORIZONTAL_DIRECTIONS).map((value) => (
                    <option key={value} value={value}>{t(directionLabelKey(value))}</option>
                  ))}
                </select>
                <button
                  type="button"
                  className="small"
                  aria-label={`${t("scene.transitionResetField")} (${t("scene.transitionDirection")})`}
                  disabled={patch?.direction == null}
                  onClick={() => update({ direction: undefined })}
                >
                  {t("common.reset")}
                </button>
              </div>
            </label>
          )}
          <label>
            {t("scene.transitionDuration")}
            <div className="row">
              <input
                type="number"
                min={0}
                max={5000}
                step={50}
                aria-label={t("scene.transitionDuration")}
                value={patch?.duration_ms ?? ""}
                placeholder={String(inherited.duration_ms)}
                onChange={(event) => {
                  const raw = event.target.value;
                  update({
                    duration_ms:
                      raw === "" ? undefined : Math.max(0, Math.min(5000, Number(raw) || 0)),
                  });
                }}
              />
              <button
                type="button"
                className="small"
                aria-label={t("scene.transitionResetField")}
                title={t("scene.transitionResetField")}
                disabled={patch?.duration_ms == null}
                onClick={() => update({ duration_ms: undefined })}
              >
                {t("common.reset")}
              </button>
            </div>
          </label>
          <label>
            {t("scene.transitionEasing")}
            <div className="row">
              <select
                aria-label={t("scene.transitionEasing")}
                value={patch?.easing ?? ""}
                onChange={(event) =>
                  update({
                    easing: event.target.value === "" ? undefined : event.target.value,
                  })
                }
              >
                <option value="">
                  {t("scene.transitionInheritEasing", { easing: inheritedEasingLabel })}
                </option>
                {EASING_OPTIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(easingLabelKey(value))}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="small"
                aria-label={`${t("scene.transitionResetField")} (${t("scene.transitionEasing")})`}
                title={t("scene.transitionResetField")}
                disabled={patch?.easing == null}
                onClick={() => update({ easing: undefined })}
              >
                {t("common.reset")}
              </button>
            </div>
          </label>
          {showColorPhase && (
            <>
              <label>
                {t("scene.transitionColor")}
                <div className="row">
                  <input
                    type="color"
                    aria-label={t("scene.transitionColor")}
                    value={effectiveColor}
                    onChange={(event) => update({ color: event.target.value })}
                  />
                  <button
                    type="button"
                    className="small"
                    aria-label={`${t("scene.transitionResetField")} (${t("scene.transitionColor")})`}
                    disabled={patch?.color == null}
                    onClick={() => update({ color: undefined })}
                  >
                    {t("common.reset")}
                  </button>
                </div>
              </label>
              <label>
                {t("scene.transitionPhase")}
                <select
                  aria-label={t("scene.transitionPhase")}
                  value={patch?.phase ?? ""}
                  onChange={(event) =>
                    update({ phase: event.target.value === "" ? undefined : event.target.value })
                  }
                >
                  <option value="">
                    {t("scene.transitionInheritValue", { value: t(`transition.phase.${effectivePhase}` as Parameters<typeof t>[0]) })}
                  </option>
                  {PHASES.map((phase) => (
                    <option key={phase} value={phase}>{t(`transition.phase.${phase}` as Parameters<typeof t>[0])}</option>
                  ))}
                </select>
              </label>
            </>
          )}
          {isZoom && (
            <div className="row">
              <label>
                {t("scene.transitionScaleFrom")}
                <div className="row">
                  <input
                    type="number"
                    min={0.1}
                    max={4}
                    step={0.01}
                    aria-label={t("scene.transitionScaleFrom")}
                    value={patch?.scale_from ?? ""}
                    placeholder={String(inherited.scale_from)}
                    onChange={(event) =>
                      update({
                        scale_from: event.target.value === "" ? undefined : Math.max(0.1, Math.min(4, Number(event.target.value) || 0.1)),
                      })
                    }
                  />
                  <button type="button" className="small" aria-label={`${t("scene.transitionResetField")} (${t("scene.transitionScaleFrom")})`} disabled={patch?.scale_from == null} onClick={() => update({ scale_from: undefined })}>{t("common.reset")}</button>
                </div>
              </label>
              <label>
                {t("scene.transitionScaleTo")}
                <div className="row">
                  <input
                    type="number"
                    min={0.1}
                    max={4}
                    step={0.01}
                    aria-label={t("scene.transitionScaleTo")}
                    value={patch?.scale_to ?? ""}
                    placeholder={String(inherited.scale_to)}
                    onChange={(event) =>
                      update({
                        scale_to: event.target.value === "" ? undefined : Math.max(0.1, Math.min(4, Number(event.target.value) || 0.1)),
                      })
                    }
                  />
                  <button type="button" className="small" aria-label={`${t("scene.transitionResetField")} (${t("scene.transitionScaleTo")})`} disabled={patch?.scale_to == null} onClick={() => update({ scale_to: undefined })}>{t("common.reset")}</button>
                </div>
              </label>
            </div>
          )}
          <label className="checkbox">
            <input
              type="checkbox"
              aria-label={t("scene.transitionSkippable")}
              checked={patch?.skippable ?? inherited.skippable}
              onChange={(event) => update({ skippable: event.target.checked })}
            />
            {t("scene.transitionSkippable")}
            {patch?.skippable != null && (
              <button
                type="button"
                className="small"
                aria-label={`${t("scene.transitionResetField")} (${t("scene.transitionSkippable")})`}
                onClick={() => update({ skippable: undefined })}
              >
                {t("common.reset")}
              </button>
            )}
          </label>
          {info.allowWait && (
            <label className="checkbox">
              <input
                type="checkbox"
                aria-label={t("scene.transitionWait")}
                checked={patch?.wait ?? inherited.wait}
                onChange={(event) => update({ wait: event.target.checked })}
              />
              {t("scene.transitionWait")}
              {patch?.wait != null && (
                <button
                  type="button"
                  className="small"
                  aria-label={`${t("scene.transitionResetField")} (${t("scene.transitionWait")})`}
                  onClick={() => update({ wait: undefined })}
                >
                  {t("common.reset")}
                </button>
              )}
            </label>
          )}
        </>
      {problems.length > 0 && (
        <ul className="rich-problems" data-testid="transition-problems" role="alert">
          {problems.map((problem, index) => (
            <li key={`${problem.reason}-${index}`}>
              {t(`transition.error.${problem.reason}` as Parameters<typeof t>[0])}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
