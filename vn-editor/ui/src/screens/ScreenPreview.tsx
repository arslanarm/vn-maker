import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BannerSlotContext } from "../components/BannerSlot";
import type { Theme } from "../api/types";
import { t } from "../i18n";
import { useEditor } from "../store";
import { assetCreditsJson } from "../project/assetCreditsScreen";
import { PreviewErrorNotice } from "../components/PreviewErrorNotice";
import { VisualEditOverlay } from "../visual/VisualEditOverlay";
import { connectStills, disconnectStills } from "../visual/stills";
import { creditsEntryCount, creditsPartOfOwner, helpPreviewSection, helpSectionIndex, itemIndex, splashEntryIndex } from "../scene/helpRow";
import { optionsTabCount, optionsTabIndex } from "../scene/optionsTabs";
import { canHotSwap, PREVIEW_SWAP_LIMIT_BYTES, previewAssetSignature } from "../scene/preview-swap";
import {
  PREVIEW_GAME_STATES,
  SUPPORTED_GAME_STATES,
  PREVIEW_SCREENS,
  debouncePreview,
  previewQuery,
  screenPreviewBase,
  screenPreviewPlan,
  screenSwapStep,
  showsAchievementsTab,
  showsCreditsTab,
  type PreviewGameState,
  type PreviewScreenId,
} from "./preview-intent";

let screenGeneration = 0;
function nextGeneration(): string {
  screenGeneration += 1;
  return `s${Date.now()}-${screenGeneration}`;
}

export function ScreenPreview({
  theme: realTheme,
  tryOn = null,
  screen,
  gameState,
  onScreen,
  onGameState,
  hidePickers = false,
  hideScreenPicker = false,
  revealOnClick = false,
}: {
  theme: Theme;
  /** A style being tried on: shown instead of `theme`, swapped into the same
   * player when it comes, changes and goes (no reload). */
  tryOn?: Theme | null;
  screen: PreviewScreenId;
  gameState: PreviewGameState;
  onScreen: (screen: PreviewScreenId) => void;
  onGameState: (state: PreviewGameState) => void;
  hidePickers?: boolean;
  hideScreenPicker?: boolean;
  revealOnClick?: boolean;
}) {
  const bannerSlot = useContext(BannerSlotContext);
  const snapshot = useEditor((state) => state.snapshot);
  const api = useEditor((state) => state.api);
  const visualEditMode = useEditor((state) => state.visualEditMode);
  const creditsTab = useEditor((state) => showsCreditsTab(screen, state.visualSelectedId));
  const achievementsTab = useEditor((state) => showsAchievementsTab(screen, state.visualSelectedId));
  const visualHelpRow = useEditor((state) => state.visualHelpRow);
  const visualHelpTab = useEditor((state) => state.visualHelpTab);
  const visualCredits = useEditor((state) => state.visualCredits);
  const visualSplashEntry = useEditor((state) => state.visualSplashEntry);
  const visualOptionsTab = useEditor((state) => state.visualOptionsTab);
  const visualSelectedId = useEditor((state) => state.visualSelectedId);
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState<"1280x720" | "1920x1080">("1280x720");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [mock, setMock] = useState(false);
  const generation = useRef(0);
  const startScene = (snapshot?.project as unknown as { meta?: { start_scene?: string } })?.meta?.start_scene ?? "";
  const projectJson = JSON.stringify(snapshot?.project ?? null);
  const theme = tryOn ?? realTheme;
  // What the player shows: the tried style, else the project's theme.
  const themeJson = JSON.stringify(theme);
  const realThemeJson = JSON.stringify(realTheme);
  const screensJson = JSON.stringify(snapshot?.screens ?? null);
  const assetSignature = previewAssetSignature(snapshot?.assets ?? []);
  const helpTab = screen === "help"
    ? visualHelpRow
      ? helpPreviewSection(snapshot?.screens, visualHelpRow)
      : helpSectionIndex(snapshot?.screens?.help?.length ?? 0, visualHelpTab)
    : 0;
  const splashEntry = screen === "splash" ? splashEntryIndex(snapshot?.screens, visualSplashEntry) : 0;
  const optionsTab = screen === "settings" ? optionsTabIndex(optionsTabCount(theme), visualOptionsTab) : 0;
  const creditsPart = helpSectionIndex(
    snapshot?.screens?.credits?.length ?? 0,
    visualCredits?.part ?? creditsPartOfOwner(snapshot?.screens, visualSelectedId) ?? 0,
  );
  const creditsEntryIndex = itemIndex(creditsEntryCount(snapshot?.screens, creditsPart), visualCredits?.entry ?? 0);
  const creditsEntry = screen === "extras" && creditsTab && creditsEntryIndex != null
    ? { part: creditsPart, entry: creditsEntryIndex }
    : null;
  // What the loaded player was built for. An edit of the project or its theme
  // loads a new player as before; only a tried style comes and goes in place.
  const base = screenPreviewBase({ screen, gameState, creditsTab, achievementsTab, helpTab, splashEntry, creditsEntry, optionsTab, projectJson, themeJson: realThemeJson, screensJson, assetSignature, startScene });
  const loadedBase = useRef<string | null>(null);
  // The theme last handed to the player ("" until its first swap).
  const frameContent = useRef("");
  // The look the player was loaded with, and the last look a swap was refused for.
  const builtContent = useRef("");
  const refusedContent = useRef<string | null>(null);
  const swap = useRef({ known: false, supported: false, limit: PREVIEW_SWAP_LIMIT_BYTES });
  // Bumped when the player says what it can do, so a waiting swap goes out.
  const [capsTick, setCapsTick] = useState(0);
  // Swaps sent to this player (tests wait on it instead of on time).
  const [swaps, setSwaps] = useState(0);
  const urlRef = useRef("");
  urlRef.current = url;
  // The address whose page is in the frame. Until a new one has loaded, the
  // player before it is still there and answers.
  const loadedUrl = useRef("");
  const readyRef = useRef(false);
  readyRef.current = ready;
  const [reloadTick, setReloadTick] = useState(0);

  useEffect(() => {
    if (!snapshot || !startScene) return;
    const plan = screenPreviewPlan({
      loadedBase: loadedBase.current,
      base,
      // A player still loading gets the new content once it is ready.
      canSwap: canHotSwap({
        supported: swap.current.supported || !swap.current.known || !readyRef.current,
        currentUrl: urlRef.current,
        projectJson,
        themeJson,
        limit: swap.current.limit,
      }),
    });
    // The swap effect below sends the tried style to the same player.
    if (plan === "swap") return;
    const seq = generation.current + 1;
    generation.current = seq;
    let cancelled = false;
    const debouncer = debouncePreview<null>(300, () => {
      void (async () => {
        try {
          const info = await api.previewStill({
            scene: startScene,
            play: false,
            project_json: projectJson,
            theme_json: themeJson,
            screens_json: screensJson,
            generation: nextGeneration(),
          });
          if (cancelled || generation.current !== seq) return;
          const sep = info.url.includes("?") ? "&" : "?";
          loadedBase.current = base;
          // The ready player is handed its project and theme once, as before
          // (the browser mock learns the theme only from a swap).
          frameContent.current = "";
          builtContent.current = themeJson;
          // Until the new player says it can swap.
          swap.current = { known: false, supported: false, limit: PREVIEW_SWAP_LIMIT_BYTES };
          setReady(false);
          setSwaps(0);
          setMock(Boolean(info.mock));
          setUrl(`${info.url}${sep}${previewQuery(screen, gameState, creditsTab, helpTab, splashEntry, creditsEntry, achievementsTab, optionsTab)}&still=1&audio=0&visual_edit=1`);
          setError(null);
        } catch (err) {
          if (!cancelled) setError(err);
        }
      })();
    });
    debouncer.schedule(null);
    return () => {
      cancelled = true;
      debouncer.cancel();
    };
    // `base` covers screen, state, credits tab, project, theme, screens and assets.
  }, [api, base, projectJson, snapshot, startScene, themeJson, reloadTick]);

  // The player on the stage also draws the stills on the strip and style cards.
  useEffect(() => {
    if (!url) return;
    const onMessage = (event: MessageEvent) => {
      const source = frameRef.current?.contentWindow;
      if (!source || event.source !== source) return;
      const data = event.data as { type?: string; swap_project?: boolean; max_swap_bytes?: number } | null;
      if (data?.type === "vn-preview-capabilities") {
        swap.current = {
          known: true,
          supported: Boolean(data.swap_project),
          limit: Number(data.max_swap_bytes ?? PREVIEW_SWAP_LIMIT_BYTES),
        };
        setCapsTick((tick) => tick + 1);
      } else if (data?.type === "vn-preview-error" && swap.current.supported) {
        // A refused swap falls back to one reload, as in the scene preview;
        // the player loaded with that look is not given it again.
        refusedContent.current = frameContent.current;
        swap.current = { known: true, supported: false, limit: PREVIEW_SWAP_LIMIT_BYTES };
        loadedBase.current = null;
        setReloadTick((tick) => tick + 1);
      }
      // Only the player of this address draws the cards: one on its way out would
      // take their requests with it, and the new one would never be asked.
      if (loadedUrl.current === url) connectStills(frameRef, source, url, event.data);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [url]);
  useEffect(() => () => disconnectStills(frameRef), []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const data = event.data as { type?: string; screen?: string } | null;
      if (data?.type === "vn-preview-ready") setReady(data.screen === screen);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [screen]);

  // A tried style (and the theme back after it) goes to the ready player in
  // place: no reload, and the stills it draws for the cards keep coming. Cards
  // name their own theme, so they need not be asked again.
  useEffect(() => {
    if (!ready || !url) return;
    const content = themeJson;
    const step = screenSwapStep({
      content,
      handed: frameContent.current,
      built: builtContent.current,
      known: swap.current.known,
      supported: swap.current.supported,
      refused: refusedContent.current,
    });
    // "wait": the player has not said yet whether it can swap.
    if (step === "none" || step === "wait") return;
    if (step === "skip") {
      // Loaded with this look already; it cannot (or would not) take it again.
      frameContent.current = content;
      return;
    }
    if (step === "reload") {
      // A player that cannot swap is loaded once more with the new look.
      loadedBase.current = null;
      setReloadTick((tick) => tick + 1);
      return;
    }
    try {
      frameRef.current?.contentWindow?.postMessage(
        {
          type: "swap_project",
          project_json: projectJson,
          theme_json: themeJson,
          screens_json: screensJson,
          asset_credits_json: assetCreditsJson(projectJson, themeJson),
        },
        "*",
      );
    } catch {
      // cross-origin preview (real player) receives the snapshot another way
    }
    frameContent.current = content;
    setSwaps((count) => count + 1);
  }, [projectJson, ready, screensJson, themeJson, url, capsTick]);

  // Browser mock player is static HTML; tint its title screen with the active
  // theme colours so style try-on and theme edits remain visible on the stage.
  useEffect(() => {
    if (!mock || !ready) return;
    const doc = frameRef.current?.contentDocument;
    if (!doc) return;
    const styleId = "vn-mock-theme-preview";
    const existing = doc.getElementById(styleId);
    if (existing) existing.remove();
    if (screen !== "title" && screen !== "splash") return;
    const title = (theme as Record<string, any>)?.title ?? {};
    const hasBgImage = typeof title.background === "string" && title.background.length > 0;
    if (hasBgImage) return;
    const bg = typeof title.background_color === "string" ? title.background_color : "";
    if (!bg) return;
    const titleColor = title.title_text?.color ?? "#f6e7cf";
    const subColor = title.subtitle_text?.color ?? titleColor;
    const btnBg = title.button?.normal?.color ?? "#3a2618";
    const btnFg = title.button?.normal?.text?.color ?? titleColor;
    const btnBorder = title.button?.normal?.border?.color ?? btnBg;
    const style = doc.createElement("style");
    style.id = styleId;
    style.textContent = `#still-stage { background: ${bg} !important; }
      #still-stage > div { color: ${titleColor} !important; }
      #still-stage h1 { color: ${titleColor} !important; }
      #still-stage p { color: ${subColor} !important; }
      #still-stage > div > div > div { background: ${btnBg} !important; color: ${btnFg} !important; border-color: ${btnBorder} !important; }`;
    doc.head.appendChild(style);
  }, [mock, ready, screen, theme, url]);

  const width = size === "1280x720" ? 1280 : 1920;
  const height = size === "1280x720" ? 720 : 1080;
  return (
    <section className="panel theme-preview" style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      {!hidePickers && (!hideScreenPicker || screen === "game") && (
        <div className="row" style={{ flexWrap: "wrap", gap: 6 }}>
          {!hideScreenPicker && (
            <select aria-label={t("preview.screen")} value={screen} onChange={(e) => onScreen(e.target.value as PreviewScreenId)}>
              {PREVIEW_SCREENS.map((id) => (
                <option key={id} value={id}>{t(("preview.screen." + id) as Parameters<typeof t>[0])}</option>
              ))}
            </select>
          )}
          {screen === "game" && (
            <select aria-label={t("preview.state")} value={gameState} onChange={(e) => onGameState(e.target.value as PreviewGameState)}>
              {(SUPPORTED_GAME_STATES.length ? SUPPORTED_GAME_STATES : PREVIEW_GAME_STATES).map((id) => (
                <option key={id} value={id}>{t(("preview.state." + id) as Parameters<typeof t>[0])}</option>
              ))}
            </select>
          )}
        </div>
      )}
      <div className="row" style={{ gap: 6 }}>
        <button className={size === "1280x720" ? "small active" : "small"} onClick={() => setSize("1280x720")}>1280×720</button>
        <button className={size === "1920x1080" ? "small active" : "small"} onClick={() => setSize("1920x1080")}>1920×1080</button>
      </div>
      {mock && (
        <div role="note" className="notice" style={{ fontSize: 12 }}>
          {t("preview.mockBadge")}
        </div>
      )}
      {error !== null && (bannerSlot
        ? createPortal(<PreviewErrorNotice error={error} className="error" testId="screen-preview-error" />, bannerSlot)
        : <PreviewErrorNotice error={error} className="error" testId="screen-preview-error" />)}
      <div style={{ width: "100%", aspectRatio: "16 / 9", overflow: "hidden", position: "relative", background: "#000", borderRadius: 6 }}>
        {url && (
          <iframe
            ref={frameRef}
            title="player-preview"
            src={url}
            onLoad={() => {
              loadedUrl.current = url;
              // Whoever the cards were asking is gone with its page.
              disconnectStills(frameRef);
              // It may have said what it can do before it finished loading.
              frameRef.current?.contentWindow?.postMessage({ type: "preview_capabilities_request" }, "*");
            }}
            data-preview-screen={screen}
            data-preview-state={screen === "game" ? gameState : ""}
            data-preview-ready={ready ? "1" : "0"}
            data-preview-size={size}
            data-preview-swaps={swaps}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0 }}
          />
        )}
        <VisualEditOverlay
          key={`${screen}:${gameState}`}
          active={true}
          iframeRef={frameRef}
          frameVersion={`${screen}:${gameState}:${url}`}
          screen={screen}
          state={screen === "game" ? gameState : screen}
          suppressReveal={!revealOnClick}
          suppressPopover
        />
      </div>
      <div className="muted" style={{ fontSize: 11 }}>{width}×{height}</div>
    </section>
  );
}
