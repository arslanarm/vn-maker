import { t } from "../i18n";
import {
  cleanTransitionPatch,
  INSERT_TRANSITION_KINDS,
  TRANSITION_KIND_LABEL_KEYS,
  updateTransitionPatch,
  type ResolvedTransitionValues,
  type TransitionPatch,
} from "../scene/transitions";

const EASING_OPTIONS = ["linear", "ease_in", "ease_out", "ease_in_out"] as const;

export function easingLabelKey(value: string): Parameters<typeof t>[0] {
  return (value === "linear"
    ? "easing.linear"
    : value === "ease_in"
      ? "easing.ease_in"
      : value === "ease_out"
        ? "easing.ease_out"
        : "easing.ease_in_out") as Parameters<typeof t>[0];
}

/**
 * Reusable Transition patch editor: kind writes only `{ kind }`; duration and
 * easing show their resolved inherited values as placeholders/inherit options
 * and are written only when edited. Shared by insert transitions now and the
 * full Transition picker (#4ichrj3n) later.
 */
export function TransitionPatchEditor({
  value,
  inherited,
  onChange,
  field = "transition",
  kinds = INSERT_TRANSITION_KINDS,
}: {
  value: TransitionPatch | null | undefined;
  inherited: ResolvedTransitionValues;
  onChange: (patch: TransitionPatch | null) => void;
  field?: string;
  kinds?: readonly string[];
}) {
  const patch = value ?? null;
  const kind = patch?.kind ?? "";
  const inheritedEasingLabel = t(easingLabelKey(inherited.easing));

  function changeKind(next: string) {
    if (!next) {
      onChange(null);
      return;
    }
    onChange(cleanTransitionPatch({ ...(patch ?? {}), kind: next }));
  }
  function update(changes: Partial<TransitionPatch>) {
    if (!patch) return;
    onChange(updateTransitionPatch(patch, changes));
  }

  return (
    <div className="insert-transition" data-testid="transition-patch-editor">
      <label>
        {t("scene.transitionKind")}
        <select
          aria-label={t("scene.transitionKind")}
          data-issue-field={field}
          value={kind}
          onChange={(event) => changeKind(event.target.value)}
        >
          <option value="">{t("scene.transitionInherit")}</option>
          {kinds.map((item) => (
            <option key={item} value={item}>
              {t((TRANSITION_KIND_LABEL_KEYS[item] ?? "scene.transitionKind") as Parameters<typeof t>[0])}
            </option>
          ))}
        </select>
      </label>
      {patch && (
        <>
          <p className="muted" data-testid="transition-inherited">
            {t("scene.transitionInherited", {
              duration: inherited.duration_ms,
              easing: inheritedEasingLabel,
            })}
          </p>
          <label>
            {t("scene.transitionDuration")}
            <div className="row">
              <input
                type="number"
                min={0}
                max={5000}
                step={50}
                aria-label={t("scene.transitionDuration")}
                value={patch.duration_ms ?? ""}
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
                disabled={patch.duration_ms == null}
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
                value={patch.easing ?? ""}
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
                disabled={patch.easing == null}
                onClick={() => update({ easing: undefined })}
              >
                {t("common.reset")}
              </button>
            </div>
          </label>
        </>
      )}
    </div>
  );
}
