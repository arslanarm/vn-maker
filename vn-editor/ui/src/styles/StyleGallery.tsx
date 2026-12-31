import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { askConfirm } from "../confirm";
import type { AssetEntry, StoredStyle, StylePreset, Theme } from "../api/types";
import type { Issue } from "../gen/Issue";
import { styleErrorMessage } from "../api/style";
import { ErrorNotice } from "../components/ErrorNotice";
import { useEditor } from "../store";
import { getLocale, t, tp } from "../i18n";
import { picturesLeftByLook, stillUnused } from "../project/themeImages";
import { useThemeImageSlices } from "../project/useThemeImages";
import { StagePortal, useThemeGameState, useThemeScreen } from "../v2/stage";
import { StillImage } from "../visual/StillImage";
import { stillCard } from "../visual/stillRules";
import type { PreviewGameState, PreviewScreenId } from "../screens/preview-intent";
import { styledTheme, useStyleStills } from "./styleStills";
import { fileFateText } from "./fileFates";
import { drawnColors } from "./drawnColors";
import { newVersionQuestion, originLabel } from "./newVersion";
import {
  BUNDLED_STYLE_IDS,
  STYLE_LICENSES,
  activeStylePreset,
  buildStylePresetFromTheme,
  presetDisplayDescription,
  presetDisplayName,
  styleApplyReady,
  styleHasBlockingIssues,
  styleHasPlacement,
  styleIdFromName,
  styleIssueMessages,
  uniqueStyleId,
  uniqueStylePresetId,
  styleMissingAssetsFromIssues,
  styleOrigin,
  wearsDefaultLook,
  type StyleMetadata,
  type StyleOrigin,
} from "./style";

interface StyleGalleryProps {
  theme: Theme;
  assets: AssetEntry[];
  onPreview: (theme: Theme | null) => void;
  onApply: (theme: Theme) => void;
}

const EMPTY_META: StyleMetadata = {
  name: "",
  description: "",
  author: "",
  license: "CC0-1.0",
};

export function StyleGallery({ theme, assets, onPreview, onApply }: StyleGalleryProps) {
  const api = useEditor((state) => state.api);
  const snapshotTheme = useEditor((state) => state.snapshot?.theme ?? null);
  const [bundled, setBundled] = useState<StylePreset[]>([]);
  const [myStyles, setMyStyles] = useState<StylePreset[]>([]);
  /** Stored files of My styles, by style id, and stored files that can't be used. */
  const [storedFiles, setStoredFiles] = useState<Record<string, string>>({});
  const [storedErrors, setStoredErrors] = useState<StoredStyle[]>([]);
  const [selected, setSelected] = useState<StylePreset | null>(null);
  const [hovered, setHovered] = useState<StylePreset | null>(null);
  /** `base`: the store's theme the merge was built on (#ywu3cd6a). */
  const [merged, setMerged] = useState<{ id: string; theme: Theme; issues: Issue[]; kept: string[]; replaced: string[]; base: Theme | null } | null>(null);
  const [previewError, setPreviewError] = useState<unknown>(null);
  const [status, setStatus] = useState<string | null>(null);
  // The pictures the old look left when a style was applied (#w3djrmeg),
  // counted again from the project now: Undo or deleting them brings it to 0.
  const styleLeft = useEditor((state) => state.styleLeft ?? null);
  const projectPath = useEditor((state) => state.path);
  const { slices: liveSlices } = useThemeImageSlices();
  const leftNow = liveSlices && styleLeft && styleLeft.path === projectPath ? stillUnused(liveSlices, styleLeft.pictures) : [];
  const [error, setError] = useState<unknown>(null);
  const [loadError, setLoadError] = useState<unknown>(null);
  const [saveOpen, setSaveOpen] = useState(false);
  const [meta, setMeta] = useState<StyleMetadata>(EMPTY_META);
  const [saveError, setSaveError] = useState<unknown>(null);
  const [saving, setSaving] = useState(false);
  const token = useRef(0);
  const saveButtonRef = useRef<HTMLButtonElement>(null);
  const assetPaths = useMemo(() => assets.map((asset) => asset.path), [assets]);
  const active = hovered ?? selected;
  /** The style the theme wears now — the matching one, else the one last
   * applied here this session: the files it brought are its, not the
   * artist's, so the next style may clear or swap them (#cy9e4fyb). */
  const styleWorn = useEditor((state) => state.styleWorn ?? null);
  const worn = useMemo(
    () => activeStylePreset(snapshotTheme ?? theme, [...bundled, ...myStyles]) ?? (styleWorn && styleWorn.path === projectPath ? styleWorn.preset : null),
    [snapshotTheme, theme, bundled, myStyles, styleWorn, projectPath],
  );
  /** The try-on follows the mouse (not keyboard focus). */
  const mouseHover = useRef(false);

  // A still arriving swaps the thumbnail under the pointer, and React then
  // drops the card's `mouseleave` (its target is the detached node). So while
  // the mouse tries a style on, the pointer over anything outside that card
  // ends the try.
  const hoveredId = hovered?.id ?? null;
  useEffect(() => {
    if (!hoveredId) return;
    const onOver = (event: MouseEvent) => {
      if (!mouseHover.current) return;
      const target = event.target instanceof Element ? event.target : null;
      if (target?.closest(".style-card-main")?.closest("[data-style-id]")?.getAttribute("data-style-id") === hoveredId) return;
      setHovered((current) => (current?.id === hoveredId && !target?.closest(".style-card-main") ? null : current));
    };
    document.addEventListener("mouseover", onOver);
    return () => document.removeEventListener("mouseover", onOver);
  }, [hoveredId]);

  useEffect(() => {
    let cancelled = false;
    void api
      .bundledStylePresets()
      .then((presets) => {
        if (!cancelled) setBundled(presets);
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  // My styles are kept by the editor between sessions.
  useEffect(() => {
    let cancelled = false;
    void api
      .myStylesList()
      .then((stored) => {
        if (cancelled) return;
        setMyStyles(stored.flatMap((entry) => (entry.preset ? [entry.preset] : [])));
        setStoredFiles(Object.fromEntries(stored.flatMap((entry) => (entry.preset ? [[entry.preset.id, entry.file]] : []))));
        setStoredErrors(stored.filter((entry) => entry.error));
      })
      .catch((err: unknown) => {
        if (!cancelled) setLoadError(err);
      });
    return () => {
      cancelled = true;
    };
  }, [api]);

  useEffect(() => {
    const current = ++token.current;
    if (!active) {
      setMerged(null);
      setPreviewError(null);
      onPreview(null);
      return;
    }
    let cancelled = false;
    void styledTheme(active, theme, assetPaths, snapshotTheme, worn)
      .then((result) => {
        if (cancelled || current !== token.current) return;
        setMerged({ id: active.id, theme: result.theme, issues: result.issues, kept: result.kept, replaced: result.replaced, base: snapshotTheme });
        setPreviewError(null);
        onPreview(result.theme);
      })
      .catch((err: unknown) => {
        if (cancelled || current !== token.current) return;
        setMerged(null);
        setPreviewError(err);
        onPreview(null);
      });
    return () => {
      cancelled = true;
    };
  }, [active, theme, assetPaths, onPreview, snapshotTheme, worn]);

  useEffect(() => () => onPreview(null), [onPreview]);

  const cancelDraft = useCallback(() => {
    setSelected(null);
    setHovered(null);
    setMerged(null);
    setPreviewError(null);
    onPreview(null);
    setStatus(t("visual.styleCancelled"));
  }, [onPreview]);

  const closeSaveDialog = useCallback(() => {
    setSaveOpen(false);
    setSaveError(null);
    window.requestAnimationFrame(() => saveButtonRef.current?.focus());
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented) return;
      if (saveOpen) {
        event.preventDefault();
        event.stopImmediatePropagation();
        closeSaveDialog();
        return;
      }
      if (!selected && !hovered) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelDraft();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [cancelDraft, closeSaveDialog, hovered, saveOpen, selected]);

  const allPresets = useMemo(() => [...bundled, ...myStyles], [bundled, myStyles]);
  const [screen] = useThemeScreen<PreviewScreenId>();
  const [gameState] = useThemeGameState<PreviewGameState>();
  const { requests: stillRequests, ready: stillsReady } = useStyleStills(allPresets, theme, assetPaths, snapshotTheme, screen, gameState, worn);
  const appliedPreset = useMemo(
    () => activeStylePreset(snapshotTheme ?? theme, allPresets),
    [snapshotTheme, theme, allPresets],
  );
  /** The built-in style the look comes from, when it wears none as it is. */
  const [found, setFound] = useState<{ theme: Theme | null; origin: StyleOrigin | null; plain: boolean } | null>(null);
  // A style of the artist's own can be an earlier version of a built-in one.
  const wearsBuiltIn = appliedPreset !== null && bundled.some((item) => item.id === appliedPreset.id && item === appliedPreset);
  useEffect(() => {
    if (wearsBuiltIn) return;
    let cancelled = false;
    void Promise.all([
      snapshotTheme ? styleOrigin(snapshotTheme).catch(() => null) : null,
      wearsDefaultLook(snapshotTheme).catch(() => false),
    ])
      .then(([origin, plain]) => {
        if (!cancelled) setFound({ theme: snapshotTheme, origin, plain });
      });
    return () => {
      cancelled = true;
    };
  }, [wearsBuiltIn, snapshotTheme]);
  const origin = !wearsBuiltIn && found?.theme === snapshotTheme ? (found?.origin ?? null) : null;
  const builtInName = (id: string) => {
    const preset = bundled.find((item) => item.id === id);
    return preset ? presetDisplayName(preset, true) : id;
  };
  const appliedLabel = appliedPreset
    ? t("visual.styleActive", { name: presetDisplayName(appliedPreset, bundled.some((item) => item.id === appliedPreset.id)) })
    : origin
      ? originLabel(origin, builtInName(origin.id))
      : found?.theme !== snapshotTheme
        ? ""
        : found.plain
          ? t("visual.styleActive", { name: t("visual.styleDefault") })
          : t("visual.styleCustom");

  const usedStyleIds = new Set<string>([
    ...BUNDLED_STYLE_IDS,
    ...bundled.map((preset) => preset.id),
    ...myStyles.map((preset) => preset.id),
  ]);

  /** Keeps the style for later sessions, then shows it. */
  async function addMyStyle(preset: StylePreset) {
    const file = await api.myStylesSave(JSON.stringify(preset));
    setStoredFiles((current) => ({ ...current, [preset.id]: file }));
    setMyStyles((current) => [...current.filter((item) => item.id !== preset.id), preset]);
  }

  const activeIssues = merged && active && merged.id === active.id ? merged.issues : [];
  const activeBlocked = activeIssues.length > 0 && styleHasBlockingIssues(activeIssues);
  const readyState = (storedTheme: Theme | null) => ({
    selectedId: selected?.id ?? null,
    merged,
    previewError: Boolean(previewError),
    blocked: activeBlocked,
    storedTheme,
  });
  // Disabled while the merge is of a theme the store no longer holds (#n4dmst45).
  const selectedReady = styleApplyReady(readyState(snapshotTheme));

  function applySelected() {
    // The store now, not this render: an Undo right before the click.
    if (!merged || !styleApplyReady(readyState(useEditor.getState().snapshot?.theme ?? null))) return;
    const { snapshot: before, path } = useEditor.getState();
    const pictures = before ? picturesLeftByLook({ project: before.project, theme: before.theme, screens: before.screens, assets: before.assets }, merged.theme) : [];
    const preset = allPresets.find((item) => item.id === merged.id) ?? null;
    useEditor.setState({ styleLeft: { path, pictures }, styleWorn: preset ? { path, preset } : null });
    onApply(merged.theme);
    setSelected(null);
    setHovered(null);
    setMerged(null);
    setPreviewError(null);
    onPreview(null);
    setStatus(t("visual.styleApplied"));
    setError(null);
  }

  /** The new version of the style the game wears: asked first, one Undo step. */
  async function takeNewVersion() {
    const stored = () => useEditor.getState().snapshot?.theme ?? null;
    const now = async () => {
      const theme = stored();
      return theme ? styleOrigin(theme) : null;
    };
    setError(null);
    try {
      const path = useEditor.getState().path;
      const offered = await now();
      if (!offered?.update) return;
      if (!(await askConfirm(newVersionQuestion(builtInName(offered.id), offered.update.kept)))) return;
      // From the look as it is after the answer, not as it was when asked.
      const before = stored();
      const agreed = await now();
      if (!agreed?.update || agreed.id !== offered.id || stored() !== before || useEditor.getState().path !== path) return;
      setSelected(null);
      setHovered(null);
      useEditor.getState().endHistoryGroup();
      onApply(agreed.update.theme);
      useEditor.getState().endHistoryGroup();
      setStatus(t("visual.styleApplied"));
    } catch (err) {
      setError(err);
    }
  }

  async function exportPreset(preset: StylePreset) {
    setError(null);
    try {
      const result = await api.styleSave(JSON.stringify(preset));
      if (result === "cancelled") setStatus(t("visual.styleCancelled"));
      else setStatus(`${t("visual.styleSaved")}: ${result}`);
    } catch (err) {
      setError(err);
    }
  }

  async function importStyle() {
    setError(null);
    setLoadError(null);
    try {
      const result = await api.styleImport();
      if (!result) {
        setStatus(t("visual.styleCancelled"));
        return;
      }
      const taken = new Set<string>([
        ...BUNDLED_STYLE_IDS,
        ...bundled.map((preset) => preset.id),
        ...myStyles.map((preset) => preset.id),
      ]);
      const preset = uniqueStylePresetId(result.preset, taken);
      await addMyStyle(preset);
      setSelected(preset);
      setHovered(null);
      setStatus(t("visual.styleImported"));
    } catch (err) {
      setError(err);
      setStatus(null);
    }
  }

  async function saveMyStyle(event: React.FormEvent) {
    event.preventDefault();
    setSaveError(null);
    setSaving(true);
    try {
      const taken = new Set<string>([
        ...BUNDLED_STYLE_IDS,
        ...bundled.map((preset) => preset.id),
        ...myStyles.map((preset) => preset.id),
      ]);
      const id = uniqueStyleId(styleIdFromName(meta.name), taken);
      const preset = await buildStylePresetFromTheme(theme, meta, id);
      // Kept by the editor; "Export style…" on the card writes a file to share.
      await addMyStyle(preset);
      setSelected(preset);
      setHovered(null);
      setSaveOpen(false);
      setMeta(EMPTY_META);
      setStatus(t("visual.styleKept", { name: presetDisplayName(preset, false) }));
      setError(null);
    } catch (err) {
      setSaveError(err);
    } finally {
      setSaving(false);
    }
  }

  /** Asks first: the file is shared by every project and Undo can't bring it back. */
  async function deleteLocal(preset: StylePreset) {
    const agreed = await askConfirm({
      title: t("visual.styleDeleteTitle", { name: presetDisplayName(preset, false) }),
      message: t("visual.styleDeleteConfirm"),
      action: t("visual.styleDeleteAction"),
      danger: true,
    });
    if (!agreed) return;
    try {
      await api.myStylesDelete(storedFiles[preset.id] ?? `${preset.id}.vnstyle.json`);
    } catch (err) {
      setError(err);
      return;
    }
    setMyStyles((current) => current.filter((item) => item.id !== preset.id));
    if (selected?.id === preset.id) {
      setSelected(null);
      setHovered(null);
      onPreview(null);
    }
    setStatus(t("visual.styleDeleted", { name: presetDisplayName(preset, false) }));
  }

  function renderCard(preset: StylePreset, local: boolean) {
    const isActive = active?.id === preset.id;
    const isApplied = appliedPreset?.id === preset.id;
    return (
      <div
        key={preset.id}
        className={`style-card${isActive ? " active" : ""}${isApplied ? " applied" : ""}`}
        data-testid={`style-card-${preset.id}`}
        data-style-id={preset.id}
        data-style-local={local ? "1" : "0"}
        data-style-applied={isApplied ? "1" : "0"}
      >
        <button
          type="button"
          className="style-card-main"
          aria-pressed={selected?.id === preset.id}
          onClick={() => {
            setSelected(preset);
            setHovered(null);
            setStatus(null);
            setError(null);
          }}
          // `mouseover`, not `mouseenter`: a still arriving swaps the thumbnail
          // under the pointer, and React drops the enter whose `relatedTarget`
          // is that detached node. The over event comes from the live target.
          onMouseOver={() => {
            mouseHover.current = true;
            setHovered((current) => (current?.id === preset.id ? current : preset));
          }}
          onMouseLeave={() => setHovered((current) => (current?.id === preset.id ? null : current))}
          onFocus={() => {
            mouseHover.current = false;
            setHovered(preset);
          }}
          onBlur={() => setHovered((current) => (current?.id === preset.id ? null : current))}
        >
          <StillImage
            card={stillCard.style(preset.id, screen, gameState)}
            request={stillRequests.get(preset.id) ?? (stillsReady ? null : undefined)}
            className="style-card-thumb"
            fallback={drawnWindow(preset)}
          />
          <strong>
            {presetDisplayName(preset, !local)}
            {isApplied && (
              <span className="style-active-badge" data-testid={`style-active-badge-${preset.id}`}>
                {t("visual.styleActiveBadge")}
              </span>
            )}
          </strong>
          <span className="muted style-card-desc">{presetDisplayDescription(preset, !local)}</span>
        </button>
        {local && (
          <div className="row style-card-actions">
            <button
              type="button"
              className="small"
              data-testid={`style-export-${preset.id}`}
              onClick={() => void exportPreset(preset)}
            >
              {t("visual.exportStyle")}
            </button>
            <button
              type="button"
              className="small danger"
              data-testid={`style-delete-${preset.id}`}
              onClick={() => void deleteLocal(preset)}
            >
              {t("common.delete")}
            </button>
          </div>
        )}
      </div>
    );
  }

  const detail = selected;
  /** What the style keeps of the project's files and what it replaces. */
  const fates = merged && detail && merged.id === detail.id ? fileFateText(merged.kept, merged.replaced) : null;
  const detailBuiltIn = detail ? bundled.some((item) => item.id === detail.id) : false;
  const detailIssues = detail && merged && merged.id === detail.id ? merged.issues : [];
  const detailMissing = styleMissingAssetsFromIssues(detailIssues);
  const detailMessages = styleIssueMessages(detailIssues);
  const showPlacement = detail ? styleHasPlacement(detail) : false;

  return (
    <div className="style-gallery" data-testid="style-gallery">
      <div className="row spread" style={{ flexWrap: "wrap", gap: 8 }}>
        <div>
          <h3 style={{ margin: 0 }}>{t("visual.styleGallery")}</h3>
          <span className="muted" data-testid="style-active" data-style-id={appliedPreset?.id ?? "custom"} data-style-origin={origin?.id}>
            {appliedLabel}
          </span>
          {origin?.update && (
            <span className="style-new-version-line">
            <span className="muted" data-testid="style-new-version-out">{t("visual.styleNewVersionOut", { name: builtInName(origin.id) })}</span>
            <button type="button" className="small style-new-version" data-testid="style-new-version" onClick={() => void takeNewVersion()}>
              {t("visual.styleNewVersion")}
            </button>
            </span>
          )}
        </div>
        <div className="row">
          <button
            ref={saveButtonRef}
            type="button"
            className="small"
            data-testid="style-save-open"
            onClick={() => {
              setSaveError(null);
              setSaveOpen(true);
            }}
          >
            {t("visual.saveMyStyle")}
          </button>
          <button
            type="button"
            className="small"
            data-testid="style-import"
            onClick={() => void importStyle()}
          >
            {t("visual.importStyle")}
          </button>
        </div>
      </div>

      {loadError !== null && <ErrorNotice error={loadError} className="error style-error" />}
      {error !== null && <ErrorNotice error={error} testId="style-error" className="error style-error" />}
      {status && <div className="notice" role="status" data-testid="style-status">{status}</div>}
      {leftNow.length > 0 && (
        <p className="project-added-note style-left-note" role="status" data-testid="style-left-note" data-count={leftNow.length}>
          {tp("visual.styleLeftPictures", leftNow.length)}
          <button
            type="button"
            className="small"
            data-testid="style-left-show"
            onClick={() => {
              useEditor.setState({ requestedAssets: leftNow });
              useEditor.getState().setTab("library");
            }}
          >
            {t("visual.styleLeftShow")}
          </button>
          <button type="button" className="small style-left-dismiss" data-testid="style-left-dismiss" aria-label={t("visual.styleLeftDismiss")} title={t("visual.styleLeftDismiss")} onClick={() => useEditor.setState({ styleLeft: null })}>
            ×
          </button>
        </p>
      )}

      <div className="style-grid" data-testid="style-presets">
        {bundled.map((preset) => renderCard(preset, false))}
      </div>

      <h3 style={{ margin: "0.6rem 0 0" }}>{t("visual.myStyles")}</h3>
      {storedErrors.map((entry) => (
        // A stored file that can't be used is named, and doesn't hide the others.
        <div key={entry.file} className="style-stored-error" data-testid={`style-stored-error-${entry.file}`}>
          <b>{entry.file}</b>
          <ErrorNotice error={entry.error} className="error style-error" />
        </div>
      ))}
      {myStyles.length === 0 ? (
        <p className="muted" data-testid="style-my-empty">{t("visual.myStylesEmpty")}</p>
      ) : (
        <div className="style-grid" data-testid="style-my-styles">
          {myStyles.map((preset) => renderCard(preset, true))}
        </div>
      )}

      {detail && (
        <StagePortal>
          <div className="style-tryon-bar" data-testid="style-tryon-bar" role="status">
            <span className="style-tryon-text">
              <span>{t("visual.styleTrying", { name: presetDisplayName(detail, detailBuiltIn) })}</span>
              {fates?.kept && <small data-testid="style-tryon-kept">{fates.kept}</small>}
              {fates?.replaced && <small data-testid="style-tryon-replaced">{fates.replaced}</small>}
            </span>
            <button type="button" className="small" data-testid="style-cancel" onClick={cancelDraft}>
              {t("common.cancel")}
            </button>
            <button
              type="button"
              className="primary small"
              data-testid="style-apply"
              disabled={!selectedReady}
              onClick={applySelected}
            >
              {t("visual.applyStyle")}
            </button>
          </div>
        </StagePortal>
      )}
      {detail && (
        <section className="style-detail" data-testid="style-detail" data-style-id={detail.id}>
          <div className="row spread">
            <strong>{presetDisplayName(detail, detailBuiltIn)}</strong>
          </div>
          <p className="muted" style={{ margin: 0 }} data-testid="style-detail-meta">
            {t("visual.styleLicense")}: {detail.license}
            {detail.author ? ` · ${detail.author}` : ""}
          </p>
          {showPlacement && (
            <p className="notice" data-testid="style-placement-note" style={{ margin: 0 }}>
              {t("visual.stylePlacementNote")}
            </p>
          )}
          {previewError !== null && <ErrorNotice error={previewError} className="error style-error" />}
          {detailMissing.length > 0 && (
            <div className="error style-error" role="alert" data-testid="style-missing-assets">
              {t("visual.styleMissingAsset", { list: detailMissing.join(", ") })}
            </div>
          )}
          {detailMessages.length > 0 && (
            <ul className="style-issues" data-testid="style-issues">
              {detailMessages.map((message, index) => (
                <li key={index}>{message}</li>
              ))}
            </ul>
          )}
        </section>
      )}

      {saveOpen && (
        <div className="modal" role="presentation">
          <form
            className="panel style-save-dialog"
            role="dialog"
            aria-modal="true"
            aria-label={t("visual.saveMyStyle")}
            onSubmit={(event) => void saveMyStyle(event)}
          >
            <h3 style={{ margin: 0 }}>{t("visual.saveMyStyle")}</h3>
            <label className="theme-field">
              <span>{t("visual.styleName")}</span>
              <input
                data-testid="style-save-name"
                value={meta.name}
                required
                maxLength={80}
                autoFocus
                onChange={(event) => setMeta({ ...meta, name: event.target.value })}
              />
            </label>
            <label className="theme-field">
              <span>{t("visual.styleDescription")}</span>
              <input
                data-testid="style-save-description"
                value={meta.description}
                maxLength={200}
                onChange={(event) => setMeta({ ...meta, description: event.target.value })}
              />
            </label>
            <label className="theme-field">
              <span>{t("visual.styleAuthor")}</span>
              <input
                data-testid="style-save-author"
                value={meta.author}
                maxLength={80}
                onChange={(event) => setMeta({ ...meta, author: event.target.value })}
              />
            </label>
            <label className="theme-field">
              <span>{t("visual.styleLicense")}</span>
              <select
                data-testid="style-save-license"
                value={meta.license}
                onChange={(event) => setMeta({ ...meta, license: event.target.value })}
              >
                {STYLE_LICENSES.map((license) => (
                  <option key={license} value={license}>{license}</option>
                ))}
              </select>
            </label>
            {saveError !== null && <ErrorNotice error={saveError} testId="style-save-error" className="error style-error" />}
            <div className="row spread">
              <span className="muted" data-testid="style-save-id">
                id: {uniqueStyleId(styleIdFromName(meta.name), usedStyleIds)}
              </span>
              <div className="row">
                <button type="button" className="small" onClick={closeSaveDialog}>
                  {t("common.cancel")}
                </button>
                <button type="submit" className="primary small" data-testid="style-save-submit" disabled={saving}>
                  {t("common.save")}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}

/** Stand-in for a style card until its still comes (#cy9e4fyb): the style's
 * own background, button and accent colours, no words. It shimmers while the
 * still is on its way and stays still when the still can't come. */
function drawnWindow(preset: StylePreset) {
  const colors = drawnColors(preset);
  return (
    <span className="style-thumb-drawn" data-testid={`style-thumb-drawn-${preset.id}`} style={{ background: colors.background }}>
      <span className="style-thumb-button" style={{ background: colors.button, borderColor: colors.accent }} />
      <span className="style-thumb-button short" style={{ background: colors.button, borderColor: colors.accent }} />
    </span>
  );
}

