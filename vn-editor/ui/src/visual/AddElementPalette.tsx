import { useEffect, useRef, useState } from "react";
import { t } from "../i18n";
import { errorMessage } from "../errors";
import { useEditor } from "../store";
import { themeWord } from "../theme/labels";
import { AssetPicker } from "../components/AssetPicker";
import type { PreviewScreenId } from "../screens/preview-intent";
import {
  QUICK_BUTTON_ACTIONS,
  TITLE_BUTTON_ACTIONS,
  UNSUPPORTED_PALETTE_KINDS,
  actionsForKind,
  applyPaletteInsertion,
  defaultPaletteAction,
  insertPaletteEntry,
  isPaletteActionShown,
  paletteInsertionIndex,
  paletteKindsForScreen,
  parseScreensFocusTarget,
  type PaletteSupportedKind,
  type PaletteUnsupportedKind,
} from "./palette";

const ADD_LABEL_KEYS: Record<PaletteSupportedKind, string> = {
  splash: "visual.addSplash",
  help_section: "visual.addHelpSection",
  help_row: "visual.addHelpRow",
  credit_page: "visual.addCreditPage",
  credit_block: "visual.addCreditBlock",
  jukebox_track: "visual.addJukeboxTrack",
  achievement: "visual.addAchievement",
  title_button: "visual.addTitleButton",
  quick_button: "visual.addQuickButton",
  title_decoration: "visual.addDecoration",
  menu_chrome_decoration: "visual.addDecoration",
};

const UNSUPPORTED_LABEL_KEYS: Record<PaletteUnsupportedKind, string> = {
  custom_element: "visual.addUnsupported.customElement",
  new_screen: "visual.addUnsupported.newScreen",
  nvl: "visual.addUnsupported.nvl",
  per_screen_element: "visual.addUnsupported.perScreenElement",
};

function labelFor(kind: PaletteSupportedKind): string {
  return t(ADD_LABEL_KEYS[kind] as Parameters<typeof t>[0]);
}

export function AddElementPalette({ screen }: { screen: PreviewScreenId }) {
  const snapshot = useEditor((state) => state.snapshot);
  const theme = snapshot?.theme ?? null;
  const screens = snapshot?.screens ?? null;
  const assets = snapshot?.assets ?? [];
  const visualSelectedId = useEditor((state) => state.visualSelectedId);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [audioAsset, setAudioAsset] = useState<string | null>(null);
  const [titleAction, setTitleAction] = useState("");
  const [quickAction, setQuickAction] = useState("");
  const focusedScreensPath = useRef<string | null>(null);

  useEffect(() => {
    focusedScreensPath.current = null;
  }, [visualSelectedId]);

  useEffect(() => {
    const onFocusPath = (event: Event) => {
      const detail = (event as CustomEvent<{ kind?: string; path?: string | null } | null>).detail;
      if (!detail || detail.kind !== "screens") return;
      const path = detail.path ?? null;
      focusedScreensPath.current = path && parseScreensFocusTarget(path) ? path : null;
    };
    window.addEventListener("vn-visual-focus-path", onFocusPath);
    return () => window.removeEventListener("vn-visual-focus-path", onFocusPath);
  }, []);

  function captureFocusedField() {
    const active = document.activeElement as HTMLElement | null;
    const scope = active?.closest<HTMLElement>("[data-screens-field]");
    const path = scope?.dataset.screensField ?? null;
    if (path && parseScreensFocusTarget(path)) {
      focusedScreensPath.current = path;
    } else if (!active?.closest(".screens-content")) {
      focusedScreensPath.current = null;
    }
  }

  const kinds = paletteKindsForScreen(screen);
  const titleValue =
    titleAction && (TITLE_BUTTON_ACTIONS as readonly string[]).includes(titleAction)
      ? titleAction
      : defaultPaletteAction("title_button", theme);
  const quickValue =
    quickAction && (QUICK_BUTTON_ACTIONS as readonly string[]).includes(quickAction)
      ? quickAction
      : defaultPaletteAction("quick_button", theme);

  async function add(kind: PaletteSupportedKind, extra: { action?: string; asset?: string } = {}) {
    if (busy) return;
    setBusy(true);
    setError(null);
    try {
      const state = useEditor.getState();
      const screensNow = state.snapshot?.screens ?? null;
      const index = paletteInsertionIndex(
        kind,
        screensNow,
        focusedScreensPath.current,
        state.visualSelectedId,
      );
      const insertion = await insertPaletteEntry({
        kind,
        theme: state.snapshot?.theme ?? null,
        screens: screensNow,
        ...extra,
        ...(index != null ? { index } : {}),
      });
      if (!useEditor.getState().snapshot) return;
      applyPaletteInsertion(useEditor, insertion, kind);
    } catch (cause) {
      setError(t("visual.addFailed", { message: errorMessage(cause) }));
    } finally {
      setBusy(false);
    }
  }

  function entryDisabled(kind: PaletteSupportedKind): boolean {
    if (busy) return true;
    if (kind === "jukebox_track") return !audioAsset;
    if (kind === "help_row") return (screens?.help?.length ?? 0) === 0;
    if (kind === "credit_block") return (screens?.credits?.length ?? 0) === 0;
    return false;
  }

  function disabledTitle(kind: PaletteSupportedKind): string | undefined {
    if (kind === "jukebox_track" && !audioAsset) return t("visual.pickAudioFirst");
    if (kind === "help_row" && (screens?.help?.length ?? 0) === 0) return t("visual.addHelpRowNeedsSection");
    if (kind === "credit_block" && (screens?.credits?.length ?? 0) === 0) return t("visual.addCreditBlockNeedsPage");
    return undefined;
  }

  return (
    <section
      className="panel add-element-palette"
      data-testid="add-element-palette"
      onPointerDownCapture={captureFocusedField}
    >
      <h3>{t("visual.addElement")}</h3>
      <p className="muted">{t("visual.addElementTitle")}</p>
      <div className="palette-list">
        {kinds.map((kind) => {
          if (kind === "title_button" || kind === "quick_button") {
            const value = kind === "title_button" ? titleValue : quickValue;
            const setValue = kind === "title_button" ? setTitleAction : setQuickAction;
            const actions = actionsForKind(kind);
            return (
              <div className="palette-entry palette-action-row" key={kind}>
                <label className="palette-action">
                  <span>{labelFor(kind)}</span>
                  <select
                    data-testid={`palette-action-${kind}`}
                    value={value}
                    disabled={busy}
                    onChange={(event) => setValue(event.target.value)}
                  >
                    {actions.map((action) => {
                      const shown = isPaletteActionShown(kind, action, theme);
                      return (
                        <option
                          key={action}
                          value={action}
                          disabled={shown}
                          title={shown ? t("visual.alreadyShownTitle") : undefined}
                        >
                          {themeWord(action)}
                          {shown ? ` — ${t("visual.alreadyShown")}` : ""}
                        </option>
                      );
                    })}
                  </select>
                </label>
                <button
                  type="button"
                  className="small"
                  data-testid={`palette-add-${kind}`}
                  disabled={busy}
                  onClick={() => void add(kind, { action: value })}
                >
                  {t("visual.addButton")}
                </button>
              </div>
            );
          }
          if (kind === "jukebox_track") {
            return (
              <div className="palette-entry palette-track-row" key={kind}>
                <AssetPicker
                  label={labelFor(kind)}
                  kind="audio"
                  assets={assets}
                  value={audioAsset}
                  onChange={setAudioAsset}
                />
                <button
                  type="button"
                  className="small"
                  data-testid={`palette-add-${kind}`}
                  disabled={entryDisabled(kind)}
                  title={disabledTitle(kind)}
                  onClick={() => void add(kind, { asset: audioAsset ?? "" })}
                >
                  {t("visual.addButton")}
                </button>
              </div>
            );
          }
          return (
            <div className="palette-entry" key={kind}>
              <button
                type="button"
                className="small"
                data-testid={`palette-add-${kind}`}
                disabled={entryDisabled(kind)}
                title={disabledTitle(kind)}
                onClick={() => void add(kind)}
              >
                {labelFor(kind)}
              </button>
            </div>
          );
        })}
      </div>
      <div className="palette-unsupported" data-testid="palette-unsupported">
        {UNSUPPORTED_PALETTE_KINDS.map((kind) => (
          <button
            key={kind}
            type="button"
            className="small"
            disabled
            data-testid={`palette-unsupported-${kind}`}
            title={t("visual.notSupportedYet")}
          >
            {t(UNSUPPORTED_LABEL_KEYS[kind] as Parameters<typeof t>[0])} — {t("visual.notSupportedYet")}
          </button>
        ))}
      </div>
      {error && (
        <p className="error-text" role="alert" data-testid="palette-error">
          {error}
        </p>
      )}
    </section>
  );
}
