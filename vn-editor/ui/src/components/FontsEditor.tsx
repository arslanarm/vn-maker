import type { AssetEntry } from "../api/types";
import type { Issue } from "../gen/Issue";
import { MAX_PLAYER_FONT_CHOICES, addPlayerFontChoice, resetPlayerFontChoices } from "../theme/designMapping";
import { ThemeIssues } from "./ThemeIssues";
import { t } from "../i18n";
import { themeWord } from "../theme/labels";

type FontFaceValue = { path: string; license: string };
type FaceKey = "bold" | "italic" | "bold_italic";

function FaceEditor({
  label,
  faceKey,
  face,
  pathPrefix,
  fontAssets,
  licenceAssets,
  onChange,
}: {
  label: string;
  faceKey: FaceKey;
  face: FontFaceValue | null | undefined;
  pathPrefix: string;
  fontAssets: AssetEntry[];
  licenceAssets: AssetEntry[];
  onChange: (next: FontFaceValue | null) => void;
}) {
  return (
    <div className="theme-subgroup theme-face" data-theme-path={`${pathPrefix}.${faceKey}`}>
      <span className="theme-subtitle">{label}</span>
      <label className="theme-field">
        <span>{t("theme.fontFile")}</span>
        <div className="theme-control">
          <select
            aria-label={`${label} — ${t("theme.fontFile")}`}
            value={face?.path ?? ""}
            onChange={(event) => {
              const path = event.target.value;
              onChange(path ? { path, license: face?.license ?? "" } : null);
            }}
          >
            <option value="">{t("theme.defaultInherit")}</option>
            {fontAssets.map((asset) => (
              <option key={asset.path} value={asset.path}>
                {asset.path.split("/").pop()}
              </option>
            ))}
          </select>
        </div>
      </label>
      {face && (
        <>
          <label className="theme-field">
            <span>{t("theme.licenceFile")}</span>
            <div className="theme-control">
              <select
                aria-label={`${label} — ${t("theme.licenceFile")}`}
                value={face.license ?? ""}
                onChange={(event) => onChange({ ...face, license: event.target.value })}
              >
                <option value="">{t("theme.chooseLicence")}</option>
                {licenceAssets.map((asset) => (
                  <option key={asset.path} value={asset.path}>
                    {asset.path.split("/").pop()}
                  </option>
                ))}
              </select>
              <button type="button" className="small" onClick={() => onChange(null)}>
                {t("theme.faceClear")}
              </button>
            </div>
          </label>
        </>
      )}
    </div>
  );
}

function updateHolder<T extends Record<string, any>>(holder: T, key: string, value: unknown): T {
  const next: Record<string, unknown> = { ...holder };
  if (value === null || value === undefined) delete next[key];
  else next[key] = value;
  return next as T;
}

export function FontsEditor({
  fonts,
  assets,
  issues = [],
  onChange,
}: {
  fonts: Record<string, any>;
  assets: AssetEntry[];
  issues?: Issue[];
  onChange: (next: Record<string, any>) => void;
}) {
  const fontAssets = assets.filter((asset) => asset.kind === "font");
  const licenceAssets = assets.filter((asset) => asset.kind === "licence");
  const choices: any[] = Array.isArray(fonts.player_choices) ? fonts.player_choices : [];
  const setChoices = (next: any[]) => onChange({ ...fonts, player_choices: next });
  const updateChoice = (index: number, nextChoice: any) =>
    setChoices(choices.map((item, current) => (current === index ? nextChoice : item)));
  const faceLabels: Record<FaceKey, string> = {
    bold: "theme.faceBold",
    italic: "theme.faceItalic",
    bold_italic: "theme.faceBoldItalic",
  };
  const roles = ["dialogue", "name", "ui"] as const;
  return (
    <div className="theme-group">
      {roles.map((role) => {
        const spec = fonts[role];
        return (
          <div className="theme-subgroup" key={role} data-theme-path={`fonts.${role}`}>
            <span className="theme-subtitle">{themeWord(role)}</span>
            <label className="theme-field">
              <span>{t("theme.fontFile")}</span>
              <div className="theme-control">
                <select
                  aria-label={`${themeWord(role)} — ${t("theme.fontFile")}`}
                  value={spec?.path ?? ""}
                  onChange={(event) => {
                    const path = event.target.value;
                    onChange({
                      ...fonts,
                      [role]: path ? { path, license: spec?.license ?? "" } : null,
                    });
                  }}
                >
                  <option value="">{t("theme.defaultInherit")}</option>
                  {fontAssets.map((asset) => (
                    <option key={asset.path} value={asset.path}>
                      {asset.path.split("/").pop()}
                    </option>
                  ))}
                </select>
              </div>
            </label>
            {spec && (
              <>
                <label className="theme-field">
                  <span>{t("theme.licenceFile")}</span>
                  <div className="theme-control">
                    <select
                      aria-label={`${themeWord(role)} — ${t("theme.licenceFile")}`}
                      value={spec.license ?? ""}
                      onChange={(event) =>
                        onChange({ ...fonts, [role]: { ...spec, license: event.target.value } })
                      }
                    >
                      <option value="">{t("theme.chooseLicence")}</option>
                      {licenceAssets.map((asset) => (
                        <option key={asset.path} value={asset.path}>
                          {asset.path.split("/").pop()}
                        </option>
                      ))}
                    </select>
                  </div>
                </label>
                {(["bold", "italic", "bold_italic"] as const).map((faceKey) => (
                  <FaceEditor
                    key={faceKey}
                    label={t(faceLabels[faceKey] as Parameters<typeof t>[0])}
                    faceKey={faceKey}
                    face={spec[faceKey]}
                    pathPrefix={`fonts.${role}`}
                    fontAssets={fontAssets}
                    licenceAssets={licenceAssets}
                    onChange={(face) =>
                      onChange({ ...fonts, [role]: updateHolder(spec, faceKey, face) })
                    }
                  />
                ))}
              </>
            )}
          </div>
        );
      })}
      <div className="theme-subgroup" data-theme-path="fonts.player_choices">
        <div className="row spread">
          <span className="theme-subtitle">
            {t("theme.playerChoices")} <span className="badge">{choices.length}/{MAX_PLAYER_FONT_CHOICES}</span>
          </span>
          {choices.length > 0 && (
            <button
              type="button"
              className="small"
              data-design-action="reset-player-choices"
              onClick={() => onChange(resetPlayerFontChoices(fonts))}
            >
              {t("design.fonts.resetChoices")}
            </button>
          )}
        </div>
        <p className="muted">{t("design.fonts.hint")}</p>
        <ThemeIssues issues={issues} field="fonts.player_choices" />
        {choices.map((choice, index) => {
          const update = (patch: Record<string, any>) =>
            updateChoice(index, { ...choice, ...patch });
          const faceBase = choice.path ? choice : null;
          return (
            <div className="theme-choice-font" key={index} data-theme-path={`fonts.player_choices.${index}`}>
              <div className="row spread">
                <strong>#{index + 1}</strong>
                <button
                  type="button"
                  className="small danger"
                  onClick={() => setChoices(choices.filter((_, current) => current !== index))}
                >
                  {t("common.remove")}
                </button>
              </div>
              <label className="theme-field">
                <span>{t("theme.choiceId")}</span>
                <input
                  value={choice.id ?? ""}
                  onChange={(event) => update({ id: event.target.value })}
                />
              </label>
              <label className="theme-field">
                <span>{t("theme.choiceLabel")}</span>
                <input
                  value={choice.label ?? ""}
                  onChange={(event) => update({ label: event.target.value })}
                />
              </label>
              <label className="theme-field">
                <span>{t("theme.fontFile")}</span>
                <div className="theme-control">
                  <select
                    aria-label={`${choice.id || `choice_${index + 1}`} — ${t("theme.fontFile")}`}
                    value={choice.path ?? ""}
                    onChange={(event) =>
                      update({ path: event.target.value || null })
                    }
                  >
                    <option value="">{t("theme.defaultInherit")}</option>
                    {fontAssets.map((asset) => (
                      <option key={asset.path} value={asset.path}>
                        {asset.path.split("/").pop()}
                      </option>
                    ))}
                  </select>
                </div>
              </label>
              {choice.path && (
                <label className="theme-field">
                  <span>{t("theme.licenceFile")}</span>
                  <div className="theme-control">
                    <select
                      aria-label={`${choice.id || `choice_${index + 1}`} — ${t("theme.licenceFile")}`}
                      value={choice.license ?? ""}
                      onChange={(event) => update({ license: event.target.value || null })}
                    >
                      <option value="">{t("theme.chooseLicence")}</option>
                      {licenceAssets.map((asset) => (
                        <option key={asset.path} value={asset.path}>
                          {asset.path.split("/").pop()}
                        </option>
                      ))}
                    </select>
                  </div>
                </label>
              )}
              <div className="theme-field">
                <span>{t("theme.roles")}</span>
                <div className="row">
                  {roles.map((role) => {
                    const currentRoles: string[] = Array.isArray(choice.roles) ? choice.roles : [];
                    return (
                      <label key={role} className="checkbox">
                        <input
                          type="checkbox"
                          checked={currentRoles.includes(role)}
                          onChange={(event) =>
                            update({
                              roles: event.target.checked
                                ? [...currentRoles, role]
                                : currentRoles.filter((item) => item !== role),
                            })
                          }
                        />
                        {themeWord(role)}
                      </label>
                    );
                  })}
                </div>
              </div>
              <ThemeIssues issues={issues} field={`fonts.player_choices[${index}]`} />
              {faceBase && (["bold", "italic", "bold_italic"] as const).map((faceKey) => (
                <FaceEditor
                  key={faceKey}
                  label={t(faceLabels[faceKey] as Parameters<typeof t>[0])}
                  faceKey={faceKey}
                  face={choice[faceKey]}
                  pathPrefix={`fonts.player_choices.${index}`}
                  fontAssets={fontAssets}
                  licenceAssets={licenceAssets}
                  onChange={(face) => updateChoice(index, updateHolder(choice, faceKey, face))}
                />
              ))}
            </div>
          );
        })}
        <button
          type="button"
          className="small"
          disabled={choices.length >= MAX_PLAYER_FONT_CHOICES}
          onClick={() => onChange(addPlayerFontChoice(fonts))}
        >
          {t("theme.addPlayerChoice")}
        </button>
      </div>
    </div>
  );
}
