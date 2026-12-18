import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { BannerSlotContext } from "../components/BannerSlot";
import type { Theme } from "../api/types";
import { t } from "../i18n";
import { useEditor } from "../store";
import { PreviewErrorNotice } from "../components/PreviewErrorNotice";
import { VisualEditOverlay } from "../visual/VisualEditOverlay";
import { connectStills, disconnectStills } from "../visual/stills";
import {
  PREVIEW_GAME_STATES,
  SUPPORTED_GAME_STATES,
  PREVIEW_SCREENS,
  debouncePreview,
  previewQuery,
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
  theme,
  screen,
  gameState,
  onScreen,
  onGameState,
  hidePickers = false,
  hideScreenPicker = false,
  revealOnClick = false,
}: {
  theme: Theme;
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
  const frameRef = useRef<HTMLIFrameElement>(null);
  const [size, setSize] = useState<"1280x720" | "1920x1080">("1280x720");
  const [url, setUrl] = useState("");
  const [error, setError] = useState<unknown>(null);
  const [ready, setReady] = useState(false);
  const [mock, setMock] = useState(false);
  const generation = useRef(0);
  const startScene = (snapshot?.project as unknown as { meta?: { start_scene?: string } })?.meta?.start_scene ?? "";
  const projectJson = JSON.stringify(snapshot?.project ?? null);
  const themeJson = JSON.stringify(theme);
  const screensJson = JSON.stringify(snapshot?.screens ?? null);

  useEffect(() => {
    if (!snapshot || !startScene) return;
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
          setReady(false);
          setMock(Boolean(info.mock));
          setUrl(`${info.url}${sep}${previewQuery(screen, gameState, creditsTab)}&still=1&audio=0&visual_edit=1`);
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
  }, [api, creditsTab, gameState, projectJson, screen, screensJson, snapshot, startScene, themeJson]);

  // The player on the stage also draws the stills on the strip and style cards.
  useEffect(() => {
    if (!url) return;
    const onMessage = (event: MessageEvent) => {
      const source = frameRef.current?.contentWindow;
      if (source && event.source === source) connectStills(frameRef, source, url, event.data);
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

  useEffect(() => {
    if (!ready || !url) return;
    try {
      frameRef.current?.contentWindow?.postMessage(
        {
          type: "swap_project",
          project_json: projectJson,
          theme_json: themeJson,
          screens_json: screensJson,
        },
        "*",
      );
    } catch {
      // cross-origin preview (real player) receives the snapshot another way
    }
  }, [projectJson, ready, screensJson, themeJson, url]);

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
            data-preview-screen={screen}
            data-preview-state={screen === "game" ? gameState : ""}
            data-preview-ready={ready ? "1" : "0"}
            data-preview-size={size}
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
