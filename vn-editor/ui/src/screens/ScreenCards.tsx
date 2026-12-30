import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { t } from "../i18n";
import { useEditor } from "../store";
import { StillImage } from "../visual/StillImage";
import { stills } from "../visual/stills";
import { wheelPixels } from "../wheel";
import { hoverPreviewDelay, hoverPreviewPlace, stillCard } from "../visual/stillRules";
import { PREVIEW_SCREENS, type PreviewGameState, type PreviewScreenId } from "./preview-intent";
import { closeWhenPageMoves, pageScrolls } from "../visual/pageScroll";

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
  const timer = useRef<number | undefined>(undefined);
  /** When a picture was last open; a click forgets it. */
  const openUntil = useRef(-Infinity);
  const close = useCallback(() => {
    window.clearTimeout(timer.current);
    setHover(null);
  }, []);
  // Choosing a screen puts it on the stage: nothing may cover it.
  const dismiss = useCallback(() => {
    openUntil.current = -Infinity;
    close();
  }, [close]);
  useEffect(() => dismiss, [selected, dismiss]);
  useEffect(() => {
    if (!hover) return;
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") dismiss(); };
    window.addEventListener("keydown", onKey);
    window.addEventListener("resize", dismiss);
    const still = closeWhenPageMoves(hover.element, dismiss);
    return () => {
      still();
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("resize", dismiss);
    };
  }, [hover, dismiss]);
  const show = (screen: PreviewScreenId, by: "pointer" | "keyboard", element: HTMLElement) => {
    const sinceOpen = hover ? 0 : performance.now() - openUntil.current;
    close();
    const delay = hoverPreviewDelay(by, { selected: screen === selected, sinceOpen });
    if (delay === null) return;
    const open = () => setHover({ screen, element, at: element.getBoundingClientRect() });
    if (delay) timer.current = window.setTimeout(open, delay);
    else open();
  };
  const leave = () => {
    if (hover) openUntil.current = performance.now();
    close();
  };
  // Tab scrolls a card into view after focusing it: the picture moves along.
  const follow = () => setHover((now) => now && { ...now, at: now.element.getBoundingClientRect() });
  // An ordinary mouse wheel only turns up and down; the cards lie in one row.
  const row = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const element = row.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      // On a narrow window's page the wheel over the cards is the page's.
      if (event.deltaX || event.shiftKey || event.ctrlKey || pageScrolls()) return;
      const before = element.scrollLeft;
      element.scrollLeft += wheelPixels(event.deltaY, event.deltaMode, element.clientWidth);
      if (element.scrollLeft !== before) event.preventDefault();
    };
    // React's own wheel listener is passive and could not keep the page still.
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, []);
  return (
    <div ref={row} className="v2-strip-cards" onScroll={follow}>
      {PREVIEW_SCREENS.map((id) => {
        const name = t(("preview.screen." + id) as Parameters<typeof t>[0]);
        return (
          <button
            key={id}
            type="button"
            aria-label={`${label}: ${name}`}
            className={`v2-strip-card v2-screen-card${selected === id ? " active" : ""}`}
            data-testid={testIds ? `strip-card-${id}` : undefined}
            onClick={() => { dismiss(); onSelect(id); }}
            onMouseEnter={(event) => show(id, "pointer", event.currentTarget)}
            onMouseLeave={leave}
            onFocus={(event) => { if (event.currentTarget.matches(":focus-visible")) show(id, "keyboard", event.currentTarget); }}
            onBlur={leave}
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
