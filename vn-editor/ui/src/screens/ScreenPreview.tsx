import { useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BannerSlotContext } from "../components/BannerSlot";
import type { Theme } from "../api/types";
import { t } from "../i18n";
import { useEditor } from "../store";
import { assetCreditsJson } from "../project/assetCreditsScreen";
import { PreviewErrorNotice } from "../components/PreviewErrorNotice";
import { useGameFrame } from "../visual/gameFrame";
import { GAME_WINDOWS, type GameWindowId } from "../visual/gameWindow";
import { VisualEditOverlay } from "../visual/VisualEditOverlay";
import { connectStills, disconnectStills, stills } from "../visual/stills";
import { buildVisualQuery, VISUAL_QUERY_CAPABILITY } from "../visual/protocol";
import { creditsEntryCount, creditsPartOfOwner, helpPreviewSection, helpSectionIndex, itemIndex, splashEntryIndex } from "../scene/helpRow";
import { optionsTabCount, optionsTabIndex } from "../scene/optionsTabs";
import { withoutLayerMarks } from "../scene/layerMarks";
import { learnPlayer, sentTheme } from "../visual/olderPlayer";
import { OldTemplatesNote } from "../visual/OldTemplatesNote";
import { useStage } from "../visual/stageSession";
import { parseStageCapabilities } from "../visual/stageProtocol";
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
  takesLookInPlace,
  showsAchievementsTab,
  showsCreditsTab,
  type PreviewGameState,
  type PreviewScreenId,
} from "./preview-intent";

const swapMessage = ({ projectJson, themeJson, screensJson }: { projectJson: string; themeJson: string; screensJson: string }) => {
  const theme = sentTheme(themeJson);
  return {
    type: "swap_project",
    project_json: projectJson,
    theme_json: theme,
    screens_json: screensJson,
    asset_credits_json: assetCreditsJson(projectJson, theme, useEditor.getState().snapshot?.assets ?? []),
  };
};

let screenGeneration = 0;
function nextGeneration(): string {
  screenGeneration += 1;
  return `s${Date.now()}-${screenGeneration}`;
}

/** What a player has been given. Its frames are right while the editor holds the same. */
interface Shown {
  /** The screen, state, tab and entry it shows, as in its address. */
  view: string;
  projectJson: string;
  themeJson: string;
  screensJson: string;
  assetSignature: string;
}
const sameShown = (a: Shown, b: Shown) =>
  a.view === b.view && a.themeJson === b.themeJson && a.projectJson === b.projectJson && a.screensJson === b.screensJson && a.assetSignature === b.assetSignature;

/** A player on its way in, behind the one on the stage. */
interface Incoming {
  url: string;
  /** What it is being built with. */
  base: string;
  built: Shown;
  swap: { known: boolean; supported: boolean; limit: number };
  visual: boolean;
  ready: boolean;
  /** What it was handed once it was ready; null: nothing yet. */
  handed: Shown | null;
  swapped: boolean;
  /** Its last question; a new one for each look it is handed. */
  seq: number;
  /** It has drawn what it was handed. */
  drawn: boolean;
  /** Its page has loaded whole; it can be ready, and brought in, before that. */
  loaded: boolean;
}
/** The question to an incoming player; the overlay counts its own from 1. */
const INCOMING_SEQ = 1_000_000;
/** How long an incoming page may take to say it is ready; doubled on each retry. */
const INCOMING_GIVE_UP_MS = 10_000;

export function ScreenPreview({
  theme: realTheme,
  tryOn = null,
  newest = realTheme,
  screen,
  gameState,
  onScreen,
  onGameState,
  hidePickers = false,
  hideScreenPicker = false,
  revealOnClick = false,
  gameWindow = "1280",
}: {
  theme: Theme;
  /** A style being tried on: shown instead of `theme`, swapped into the same
   * player when it comes, changes and goes (no reload). */
  tryOn?: Theme | null;
  /** The project's theme of now, when `theme` is still a little behind it. */
  newest?: Theme;
  screen: PreviewScreenId;
  gameState: PreviewGameState;
  onScreen: (screen: PreviewScreenId) => void;
  onGameState: (state: PreviewGameState) => void;
  hidePickers?: boolean;
  hideScreenPicker?: boolean;
  revealOnClick?: boolean;
  /** The window the stage shows the game in. */
  gameWindow?: GameWindowId;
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
  const [url, setUrl] = useState("");
  // The page that will replace it: loaded out of sight, so the picture does not
  // blink and the player before it goes on answering clicks and drags.
  const nextRef = useRef<HTMLIFrameElement>(null);
  const [nextUrl, setNextUrl] = useState("");
  // Which element each page is in. Another screen is loaded in the same element
  // (a new one is white at first); every page out of sight gets its own, so a
  // message of a page given up is never taken for one of its successor.
  const elements = useRef(0);
  const [element, setElement] = useState(0);
  const incoming = useRef<Incoming | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [mock, setMock] = useState(false);
  const generation = useRef(0);
  const startScene = (snapshot?.project as unknown as { meta?: { start_scene?: string } })?.meta?.start_scene ?? "";
  // As in the scene preview: a player from before `keep_layer` would refuse it.
  const keepsLayers = useStage((state) => state.keepsLayers);
  const projectNow = snapshot?.project ?? null;
  const previewProject = useMemo(() => (projectNow && keepsLayers === false ? withoutLayerMarks(projectNow) : projectNow), [projectNow, keepsLayers]);
  const projectJson = JSON.stringify(previewProject);
  const theme = tryOn ?? realTheme;
  const [stageRef, gameFrameStyle] = useGameFrame(theme, GAME_WINDOWS[gameWindow]);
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
  // Another screen, state or tab: the player before it shows something else, so
  // it does not stay on the stage while the new one loads.
  const view = previewQuery(screen, gameState, creditsTab, helpTab, splashEntry, creditsEntry, achievementsTab, optionsTab);
  const loadedView = useRef("");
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
  /** The page on the stage was brought in before its own `load` came. */
  const ownLoadDue = useRef(false);
  const readyRef = useRef(false);
  readyRef.current = ready;
  const [reloadTick, setReloadTick] = useState(0);
  const wanted: Shown = { view, projectJson, themeJson, screensJson, assetSignature };
  const latest = useRef({ wanted, base, screen });
  latest.current = { wanted, base, screen };
  /** The screens and files of the player on the stage: a swap does not bring them. */
  const built = useRef<Shown | null>(null);
  const [shown, setShown] = useState<Shown | null>(null);
  // Counts what the stage should show: another content, or another page in its place.
  const [pages, setPages] = useState(0);
  const looks = useRef({ wanted, pages, count: 1 });
  if (looks.current.pages !== pages || !sameShown(looks.current.wanted, wanted)) {
    looks.current = { wanted, pages, count: looks.current.count + 1 };
  }
  const behind = newest !== realTheme && JSON.stringify(newest) !== realThemeJson;
  const look = ready && !behind && shown && sameShown(shown, wanted) ? looks.current.count : 0;

  const lookRef = useRef(look);
  lookRef.current = look;
  const patience = useRef(INCOMING_GIVE_UP_MS);

  /** Puts the incoming player on the stage in place of the one before it. */
  const bringIn = useCallback((next: Incoming) => {
    // Out of date: the page that will replace it is on its way.
    if (next !== incoming.current || next.base !== latest.current.base) return;
    incoming.current = null;
    patience.current = INCOMING_GIVE_UP_MS;
    disconnectStills(frameRef);
    stills.release();
    loadedUrl.current = next.url;
    ownLoadDue.current = !next.loaded;
    built.current = next.built;
    swap.current = next.swap;
    builtContent.current = next.built.themeJson;
    frameContent.current = next.handed?.themeJson ?? "";
    setReady(next.ready);
    setSwaps(next.swapped ? 1 : 0);
    setShown(next.handed);
    setUrl(next.url);
    setElement(elements.current);
    setNextUrl("");
  }, []);

  /** The page is no use: the one on the stage stays. When that one shows what
   * the editor holds nothing is missing; otherwise the page is asked for again. */
  const giveUp = useCallback((next: Incoming) => {
    if (next !== incoming.current) return;
    incoming.current = null;
    setNextUrl("");
    if (next.base !== latest.current.base) return;
    // The one on the stage draws the cards until a page does come in.
    stills.release();
    if (lookRef.current) return;
    patience.current *= 2;
    loadedBase.current = null;
    setReloadTick((tick) => tick + 1);
  }, []);

  /** The next step of the incoming player: it is given the look of now, and
   * comes in once it has drawn it. */
  const advance = useCallback((next: Incoming) => {
    const { wanted: now, base: nowBase } = latest.current;
    if (next !== incoming.current || !next.ready || next.base !== nowBase) return;
    if (next.handed && next.handed.themeJson === now.themeJson) {
      if (next.drawn) bringIn(next);
      return;
    }
    const step = screenSwapStep({
      content: now.themeJson, handed: "", built: next.built.themeJson,
      known: next.swap.known, supported: next.swap.supported, refused: refusedContent.current,
    });
    if (step === "wait") return;
    // It cannot take another look: a page built with it is on its way.
    if (step === "reload") return;
    const player = nextRef.current?.contentWindow;
    if (step === "swap") {
      player?.postMessage(swapMessage(now), "*");
      next.swapped = true;
    }
    next.handed = { ...next.built, projectJson: now.projectJson, themeJson: now.themeJson };
    next.drawn = false;
    next.seq += 1;
    if (!next.visual) return bringIn(next);
    player?.postMessage(buildVisualQuery(next.seq, "elements"), "*");
  }, [bringIn]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      const next = incoming.current;
      const player = nextRef.current?.contentWindow;
      if (!next || !player || event.source !== player) return;
      const data = event.data as { type?: string; screen?: string; seq?: number; swap_project?: boolean; swap_keeps_stage?: number; max_swap_bytes?: number; visual_query?: number } | null;
      if (data?.type === "vn-preview-capabilities") {
        useStage.setState({ keepsLayers: (parseStageCapabilities(data)?.spriteLayer ?? 0) >= 1 });
        next.swap = { known: true, supported: takesLookInPlace(latest.current.screen, data), limit: Number(data.max_swap_bytes ?? PREVIEW_SWAP_LIMIT_BYTES) };
        next.visual = Number(data.visual_query ?? 0) >= VISUAL_QUERY_CAPABILITY;
      } else if (data?.type === "vn-preview-ready") {
        next.ready = data.screen === latest.current.screen;
      } else if (data?.type === "vn-preview-error") {
        // Before it is ready the page itself says what is wrong; it is shown
        // unless the player on the stage has the look of now.
        if (!next.handed) return lookRef.current ? giveUp(next) : bringIn(next);
        refusedContent.current = next.handed.themeJson;
      } else if (data?.type === "vn-preview-visual-result" && data.seq === next.seq) {
        next.drawn = true;
      } else return;
      advance(next);
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [advance, bringIn, giveUp]);
  // Back to what the incoming player was built for, or another tried style.
  useEffect(() => {
    if (incoming.current) advance(incoming.current);
  }, [advance, base, themeJson]);
  // What an incoming page did not hear or answer in time is asked again.
  useEffect(() => {
    const next = incoming.current;
    if (!nextUrl || !next) return;
    const since = performance.now();
    const timer = window.setInterval(() => {
      if (next !== incoming.current) return;
      const player = nextRef.current?.contentWindow;
      if (!next.swap.known) player?.postMessage({ type: "preview_capabilities_request" }, "*");
      else if (next.handed && !next.drawn) player?.postMessage(buildVisualQuery(next.seq, "elements"), "*");
      if (!next.drawn && performance.now() - since > patience.current) giveUp(next);
    }, 250);
    return () => window.clearInterval(timer);
  }, [giveUp, nextUrl]);

  useEffect(() => {
    if (!snapshot || !startScene) {
      stills.release();
      return;
    }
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
    if (plan === "swap") {
      // The project is again the one the player shows (an undo): it runs.
      setError(null);
      // An edit taken back before its page was asked for: the player stays.
      if (!incoming.current && loadedUrl.current === urlRef.current) stills.release();
      return;
    }
    // The player on the stage will be replaced: the cards wait for the new one.
    // After a page that never came in they do not, or they might wait for good.
    if (patience.current === INCOMING_GIVE_UP_MS) stills.hold();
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
          await learnPlayer(info);
          if (cancelled || generation.current !== seq) return;
          const sep = info.url.includes("?") ? "&" : "?";
          loadedBase.current = base;
          const address = `${info.url}${sep}${view}&still=1&audio=0&visual_edit=1`;
          const content: Shown = { view, projectJson, themeJson, screensJson, assetSignature };
          setMock(Boolean(info.mock));
          setError(null);
          incoming.current = null;
          if (readyRef.current && urlRef.current && loadedView.current === view) {
            incoming.current = {
              url: address, base, built: content, visual: false, ready: false, handed: null, swapped: false, seq: INCOMING_SEQ, drawn: false, loaded: false,
              swap: { known: false, supported: false, limit: PREVIEW_SWAP_LIMIT_BYTES },
            };
            elements.current += 1;
            setNextUrl(address);
            return;
          }
          loadedView.current = view;
          built.current = content;
          // The ready player is handed its project and theme once, as before
          // (the browser mock learns the theme only from a swap).
          frameContent.current = "";
          builtContent.current = themeJson;
          // Until the new player says it can swap.
          swap.current = { known: false, supported: false, limit: PREVIEW_SWAP_LIMIT_BYTES };
          setReady(false);
          setSwaps(0);
          setShown(null);
          setPages((count) => count + 1);
          setNextUrl("");
          ownLoadDue.current = false;
          setUrl(address);
        } catch (err) {
          if (cancelled) return;
          setError(err);
          stills.release();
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
      const data = event.data as { type?: string; swap_project?: boolean; swap_keeps_stage?: number; max_swap_bytes?: number } | null;
      if (data?.type === "vn-preview-capabilities") {
        useStage.setState({ keepsLayers: (parseStageCapabilities(data)?.spriteLayer ?? 0) >= 1 });
        swap.current = {
          known: true,
          supported: takesLookInPlace(latest.current.screen, data),
          limit: Number(data.max_swap_bytes ?? PREVIEW_SWAP_LIMIT_BYTES),
        };
        setCapsTick((tick) => tick + 1);
      } else if (data?.type === "vn-preview-error" && swap.current.supported) {
        // A refused swap falls back to one reload, as in the scene preview;
        // the player loaded with that look is not given it again.
        refusedContent.current = frameContent.current;
        swap.current = { known: true, supported: false, limit: PREVIEW_SWAP_LIMIT_BYTES };
        setShown(null);
        loadedBase.current = null;
        setReloadTick((tick) => tick + 1);
      }
      // Only the player of this address draws the cards: one on its way out would
      // take their requests with it, and the new one would never be asked.
      if (loadedUrl.current === url) connectStills(frameRef, source, url, event.data);
    };
    window.addEventListener("message", onMessage);
    // A player brought in from behind said what it can do before it was here.
    if (loadedUrl.current === url) frameRef.current?.contentWindow?.postMessage({ type: "preview_capabilities_request" }, "*");
    return () => window.removeEventListener("message", onMessage);
  }, [url]);
  useEffect(() => () => {
    disconnectStills(frameRef);
    stills.release();
  }, []);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      // An incoming player has its own readiness.
      if (nextRef.current && event.source === nextRef.current.contentWindow) return;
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
      setShown(built.current);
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
        swapMessage({ projectJson, themeJson, screensJson }),
        "*",
      );
    } catch {
      // cross-origin preview (real player) receives the snapshot another way
    }
    frameContent.current = content;
    if (built.current) setShown({ ...built.current, projectJson, themeJson });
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
      {mock && (
        <div role="note" className="notice" style={{ fontSize: 12 }}>
          {t("preview.mockBadge")}
        </div>
      )}
      <OldTemplatesNote layers={previewProject !== projectNow} projectJson={projectJson} themeJson={themeJson} />
      {error !== null && (bannerSlot
        ? createPortal(<PreviewErrorNotice error={error} className="error" testId="screen-preview-error" />, bannerSlot)
        : <PreviewErrorNotice error={error} className="error" testId="screen-preview-error" />)}
      <div ref={stageRef} style={{ width: "100%", aspectRatio: "16 / 9", overflow: "hidden", position: "relative", background: "#000", borderRadius: 6 }}>
        {url && (
          <iframe
            key={element}
            ref={frameRef}
            title="player-preview"
            src={url}
            onLoad={() => {
              loadedUrl.current = url;
              // Whoever the cards were asking is gone with its page, unless this
              // is the page they ask: it only had pictures still to load, and
              // what they asked would be drawn again (#2fyyf28c).
              if (!ownLoadDue.current) disconnectStills(frameRef);
              ownLoadDue.current = false;
              // Out of date already: the cards go on waiting for the next one.
              if (loadedBase.current === base) stills.release();
              // It may have said what it can do before it finished loading.
              frameRef.current?.contentWindow?.postMessage({ type: "preview_capabilities_request" }, "*");
            }}
            data-preview-screen={screen}
            data-preview-state={screen === "game" ? gameState : ""}
            data-preview-ready={ready ? "1" : "0"}
            data-preview-swaps={swaps}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, ...gameFrameStyle }}
          />
        )}
        {nextUrl && (
          // Always after the one on the stage: brought in, it stays the same
          // element in the same place and is not loaded again.
          <iframe
            key={elements.current}
            ref={nextRef}
            title="player-preview-next"
            src={nextUrl}
            onLoad={() => {
              if (incoming.current?.url === nextUrl) incoming.current.loaded = true;
            }}
            aria-hidden="true"
            tabIndex={-1}
            style={{ position: "absolute", inset: 0, width: "100%", height: "100%", border: 0, ...gameFrameStyle, opacity: 0, pointerEvents: "none" }}
          />
        )}
        <VisualEditOverlay
          key={`${screen}:${gameState}`}
          active={true}
          iframeRef={frameRef}
          frameVersion={`${screen}:${gameState}:${url}`}
          screen={screen}
          state={screen === "game" ? gameState : screen}
          gameWindow={gameWindow}
          look={look}
          swaps={swaps}
          suppressReveal={!revealOnClick}
          suppressPopover
        />
      </div>
    </section>
  );
}
