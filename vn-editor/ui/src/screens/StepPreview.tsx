import { useEffect, useMemo, useRef, useState } from "react";
import type { Scene } from "../gen/Scene";
import type { Step } from "../gen/Step";
import { t } from "../i18n";
import { useEditor } from "../store";
import { visualStateAt, type VisualStateAt } from "../scene/visual-state";

const ASPECTS = [
  { id: "project", label: "project" },
  { id: "16:9", label: "16:9" },
  { id: "4:3", label: "4:3" },
  { id: "21:9", label: "21:9" },
] as const;

type AspectId = (typeof ASPECTS)[number]["id"];

function aspectRatio(id: AspectId, projectWidth: number, projectHeight: number): string {
  if (id === "project") return `${projectWidth} / ${projectHeight}`;
  if (id === "4:3") return "4 / 3";
  if (id === "21:9") return "21 / 9";
  return "16 / 9";
}

export function StepPreview({
  scene,
  step,
  stepIndex,
}: {
  scene: Scene;
  step: Step | undefined;
  stepIndex: number;
}) {
  const snapshot = useEditor((state) => state.snapshot);
  const api = useEditor((state) => state.api);
  const infoMock = useEditor((state) => state.infoMock);
  const [visible, setVisible] = useState(true);
  const [aspect, setAspect] = useState<AspectId>("project");
  const [stateAt, setStateAt] = useState<VisualStateAt | null>(null);
  const [fromState, setFromState] = useState<VisualStateAt | null>(null);
  const [displayedUrl, setDisplayedUrl] = useState("");
  const [preloadUrl, setPreloadUrl] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const frame = useRef<HTMLIFrameElement>(null);
  const generation = useRef(0);
  const contentKey = useRef("");
  const displayedUrlRef = useRef("");

  const projectWidth = Number((snapshot?.theme?.screen as Record<string, unknown> | undefined)?.base_width ?? 1280);
  const projectHeight = Number((snapshot?.theme?.screen as Record<string, unknown> | undefined)?.base_height ?? 720);
  const projectJson = JSON.stringify(snapshot?.project ?? null);
  const themeJson = JSON.stringify(snapshot?.theme ?? null);

  // Debounced (150 ms) still state. Step/scene changes only send show_state into
  // the already-loaded player; content/theme changes prepare a new bundle and
  // swap the iframe once (keeping the old frame visible until loaded).
  useEffect(() => {
    if (!snapshot?.project.scenes) return;
    const project = snapshot.project;
    const seq = generation.current + 1;
    generation.current = seq;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const next = await visualStateAt(project, scene.id, stepIndex);
          const prev = stepIndex > 0 ? await visualStateAt(project, scene.id, stepIndex - 1) : null;
          if (cancelled || generation.current !== seq) return;
          if (prev?.choice?.length) {
            next.assumed = [...(next.assumed ?? []), t("preview.afterChoice")];
          }
          const key = `${projectJson}\n${themeJson}`;
          const currentUrl = displayedUrlRef.current;
          const contentChanged = key !== contentKey.current || !currentUrl;
          contentKey.current = key;
          let nextUrl = currentUrl;
          if (contentChanged || !currentUrl) {
            const info = await api.previewStill({
              scene: scene.id,
              step_id: step?.id,
              play: false,
              project_json: projectJson,
              theme_json: themeJson,
            });
            if (cancelled || generation.current !== seq) return;
            nextUrl = info.url;
          } else if (cancelled || generation.current !== seq) {
            return;
          }
          setStateAt(next);
          setFromState(prev);
          setError(null);
          if (!currentUrl) {
            displayedUrlRef.current = nextUrl;
            setDisplayedUrl(nextUrl);
          } else if (contentChanged && nextUrl !== currentUrl) {
            // Keep the old frame on screen while the new bundle loads.
            setPreloadUrl(nextUrl);
          } else {
            frame.current?.contentWindow?.postMessage(
              { type: "show_state", scene: scene.id, step: step?.id, still: true, state: next, mock: infoMock },
              "*",
            );
          }
        } catch (cause) {
          if (cancelled || generation.current !== seq) return;
          setError(cause instanceof Error ? cause.message : String(cause));
        }
      })();
    }, 150);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [projectJson, themeJson, scene.id, step?.id, stepIndex, api, snapshot?.project, infoMock]);

  function sendState() {
    if (!stateAt) return;
    frame.current?.contentWindow?.postMessage(
      { type: "show_state", scene: scene.id, step: step?.id, still: true, state: stateAt, mock: infoMock },
      "*",
    );
  }

  useEffect(() => {
    if (loaded && displayedUrl && stateAt) sendState();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [displayedUrl, stateAt, loaded]);

  function finishPreload() {
    if (!preloadUrl) return;
    displayedUrlRef.current = preloadUrl;
    setDisplayedUrl(preloadUrl);
    setPreloadUrl("");
    setLoaded(true);
  }

  async function playMotion() {
    if (!step || playing) return;
    const duration = Number((step as { duration_ms?: number }).duration_ms ?? 0);
    setPlaying(true);
    if (infoMock) {
      frame.current?.contentWindow?.postMessage(
        {
          type: "play_state",
          scene: scene.id,
          step: step.id,
          state: stateAt,
          from: fromState,
          motion: { kind: step.type, duration_ms: duration, easing: (step as { easing?: string }).easing ?? "linear", strength: (step as { strength?: number }).strength },
        },
        "*",
      );
      window.setTimeout(() => setPlaying(false), Math.max(120, duration + 120));
      return;
    }
    try {
      const playInfo = await api.previewStill({
        scene: scene.id,
        step_id: step.id,
        play: true,
        project_json: projectJson,
        theme_json: themeJson,
      });
      setPreloadUrl(playInfo.url);
      window.setTimeout(async () => {
        try {
          const still = await api.previewStill({
            scene: scene.id,
            step_id: step.id,
            play: false,
            project_json: projectJson,
            theme_json: themeJson,
          });
          setPreloadUrl(still.url);
          setPlaying(false);
        } catch {
          setPlaying(false);
        }
      }, Math.max(150, duration + 250));
    } catch (cause) {
      setPlaying(false);
      setError(cause instanceof Error ? cause.message : String(cause));
    }
  }

  const canAnimate = step?.type === "camera" || step?.type === "camera_shake";
  const ratio = useMemo(() => aspectRatio(aspect, projectWidth, projectHeight), [aspect, projectWidth, projectHeight]);

  return (
    <section className={`panel step-preview-panel${visible ? "" : " collapsed"}`} data-testid="step-preview">
      <div className="row spread step-preview-head">
        <strong>{t("preview.title")}</strong>
        <div className="row">
          {visible && canAnimate && (
            <button className="small" onClick={() => void playMotion()} disabled={playing || !stateAt} data-testid="preview-play">
              {t("preview.playAnimation")}
            </button>
          )}
          <button className="small" onClick={() => setVisible((open) => !open)} data-testid="preview-toggle">
            {visible ? t("preview.hide") : t("preview.show")}
          </button>
        </div>
      </div>
      {visible && (
        <>
          <div className="row step-preview-aspects" role="group" aria-label={t("preview.aspect")}>
            <span className="muted">{t("preview.aspect")}</span>
            {ASPECTS.map((item) => (
              <button
                key={item.id}
                type="button"
                className={`small${aspect === item.id ? " active" : ""}`}
                data-aspect={item.id}
                onClick={() => setAspect(item.id)}
              >
                {item.id === "project" ? t("preview.projectAspect") : item.label}
              </button>
            ))}
          </div>
          {stateAt?.assumed?.length ? (
            <p className="muted preview-assumed" data-testid="preview-assumed">
              {t("preview.assumed", { assumed: stateAt.assumed.join("; ") })}
            </p>
          ) : null}
          {error && (
            <p className="error" role="alert" data-testid="preview-error">
              {t("preview.error", { message: error })}
            </p>
          )}
          <div className="step-preview-stage" style={{ aspectRatio: ratio }}>
            {displayedUrl ? (
              <iframe
                key={displayedUrl}
                ref={frame}
                className="step-preview-frame"
                data-testid="preview-frame"
                title={t("preview.frameTitle")}
                src={displayedUrl}
                onLoad={() => {
                  setLoaded(true);
                  sendState();
                }}
              />
            ) : (
              <span className="muted">{t("common.loadingPreview")}</span>
            )}
            {preloadUrl && (
              <iframe
                key={preloadUrl}
                className="step-preview-frame step-preview-preload"
                data-testid="preview-frame-preload"
                title={t("preview.frameTitle")}
                src={preloadUrl}
                onLoad={finishPreload}
              />
            )}
          </div>
        </>
      )}
    </section>
  );
}
