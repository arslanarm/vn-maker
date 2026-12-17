import { useEffect, useMemo, useState, useSyncExternalStore, type SyntheticEvent } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { useEditor } from "../store";
import { StillImage } from "../visual/StillImage";
import { stills } from "../visual/stills";
import { hoverPreviewPlace, stillCard } from "../visual/stillRules";
import { PREVIEW_SCREENS, type PreviewGameState, type PreviewScreenId } from "./preview-intent";

/** Width of a large still. */
const PREVIEW_WIDTH = 320;

function ScreenThumb({ screen, state }: { screen: PreviewScreenId; state: PreviewGameState }) {
  // The project's own look, also while a style is being tried on.
  const theme = useEditor((editor) => editor.snapshot?.theme ?? null);
  const request = useMemo(
    () => ({ screen, ...(screen === "game" ? { state } : {}), theme, large: true }),
    [screen, state, theme],
  );
  return <StillImage card={stillCard.screen(screen, state)} request={request} className="v2-screen-thumb" />;
}

/** The larger picture above a hovered or focused card: the card's own still. */
function HoverPreview({ card, at }: { card: string; at: DOMRect }) {
  const url = useSyncExternalStore(stills.subscribe, () => stills.peek(card));
  if (!url) return null;
  const place = hoverPreviewPlace(at, PREVIEW_WIDTH, { width: window.innerWidth, height: window.innerHeight });
  return createPortal(
    <div className="v2-screen-hover" data-testid="screen-hover-preview" data-card={card} style={place} aria-hidden="true">
      <img src={url} alt="" />
    </div>,
    document.body,
  );
}

export function ScreenCards({ selected, state, label, onSelect, testIds = false }: {
  selected: PreviewScreenId;
  state: PreviewGameState;
  label: string;
  onSelect: (screen: PreviewScreenId) => void;
  testIds?: boolean;
}) {
  const [hover, setHover] = useState<{ screen: PreviewScreenId; element: HTMLElement; at: DOMRect } | null>(null);
  useEffect(() => {
    if (!hover) return;
    const close = () => setHover(null);
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") close(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", close);
    };
  }, [hover]);
  const show = (screen: PreviewScreenId) => (event: SyntheticEvent<HTMLElement>) =>
    setHover({ screen, element: event.currentTarget, at: event.currentTarget.getBoundingClientRect() });
  // Tab scrolls a card into view after focusing it: the picture moves along.
  const follow = () => setHover((now) => now && { ...now, at: now.element.getBoundingClientRect() });
  const hide = () => setHover(null);
  return (
    <div className="v2-strip-cards" onScroll={follow}>
      {PREVIEW_SCREENS.map((id) => {
        const name = t(("preview.screen." + id) as Parameters<typeof t>[0]);
        return (
          <button
            key={id}
            type="button"
            aria-label={`${label}: ${name}`}
            className={`v2-strip-card v2-screen-card${selected === id ? " active" : ""}`}
            data-testid={testIds ? `strip-card-${id}` : undefined}
            onClick={() => onSelect(id)}
            onMouseEnter={show(id)}
            onMouseLeave={hide}
            onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) show(id)(event); }}
            onBlur={hide}
          >
            <ScreenThumb screen={id} state={state} />
            <b>{name}</b>
          </button>
        );
      })}
      {hover && <HoverPreview card={stillCard.screen(hover.screen, state)} at={hover.at} />}
    </div>
  );
}
