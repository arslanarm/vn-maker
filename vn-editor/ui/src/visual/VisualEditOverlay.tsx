import { useEffect, useRef, useState, type RefObject } from "react";
import { t } from "../i18n";
import { useI18n } from "../I18nProvider";
import { useEditor } from "../store";
import {
  VISUAL_QUERY_CAPABILITY,
  buildVisualQuery,
  clientToNormalized,
  cycleElement,
  elementForPath,
  focusTargetForElement,
  isGamePlacedList,
  matchesVisualExpectation,
  parseVisualResult,
  movableParent,
  parentLabelSide,
  QUICK_BACK_IN_BOX,
  resolveHit,
  takesQuickBarOutOfBox,
} from "./protocol";
import { loadVisualElements } from "./registry";
import { DragHandles } from "./DragHandles";
import { useLongPause } from "./useLongPause";
import { commitThemePatches } from "./gesture";
import { useSelectedPlace } from "./useSelectedPlace";
import { visualElementLabel } from "./elementLabel";
import { VisualPopover } from "./VisualPopover";
import { helpRowAtPoint, helpRowIndex, itemAtPoint, itemIndex } from "../scene/helpRow";
import { isListItemElement } from "./listItem";
import { isSlotOwner } from "../theme/saveSlots";
import { stills } from "./stills";
import type {
  VisualElementHit,
  VisualElementInfo,
  VisualLayout,
  VisualResultPayload,
} from "./types";

interface ResolvedVisual {
  element: VisualElementInfo;
  hit: VisualElementHit;
}

function percentBox(hit: VisualElementHit) {
  return {
    left: `${hit.rect.x * 100}%`,
    top: `${hit.rect.y * 100}%`,
    width: `${hit.rect.w * 100}%`,
    height: `${hit.rect.h * 100}%`,
  };
}

function labelStyle(hit: VisualElementHit) {
  return {
    left: `${hit.rect.x * 100}%`,
    top: `${hit.rect.y * 100}%`,
    transform: hit.rect.y < 0.08 ? "translateY(2px)" : "translateY(calc(-100% - 2px))",
  };
}

function FaceOutline({
  hit,
  label,
  className,
  testId,
}: {
  hit: VisualElementHit;
  label: string;
  className: string;
  testId: string;
}) {
  return (
    <>
      <div
        className={`visual-box ${className}`}
        style={percentBox(hit)}
        data-testid={testId}
        data-visual-element-id={hit.id}
      />
      <div
        className={`visual-tag ${className}`}
        style={labelStyle(hit)}
        data-testid={`${testId}-label`}
      >
        {label}
      </div>
    </>
  );
}

/** The selected item of a list drawn by a group's `item_rects` (a help row or
 * tab, a credits entry): one item style for every list (#fqrtuzj5). */
function ItemFrame({ rect, testId, index }: { rect: { x: number; y: number; w: number; h: number }; testId: string; index: number }) {
  return (
    <div
      className="visual-item-frame"
      style={{ left: `${rect.x * 100}%`, top: `${rect.y * 100}%`, width: `${rect.w * 100}%`, height: `${rect.h * 100}%` }}
      data-testid={testId}
      data-visual-row={index}
    />
  );
}

/** The whole bar around a selected part that moves with it (QA M3): a dashed
 * frame and its name. A click on the name selects the bar, which then drags. */
function ParentFrame({ hit, child, label, onSelect }: { hit: VisualElementHit; child: VisualElementHit; label: string; onSelect: () => void }) {
  const left = parentLabelSide(hit.rect, child.rect) === "left";
  const lift = hit.rect.y < 0.08 ? "2px" : "calc(-100% - 2px)";
  return (
    <>
      <div className="visual-box parent" style={percentBox(hit)} data-testid="visual-parent-frame" data-visual-element-id={hit.id} />
      <button
        type="button"
        className="visual-tag parent"
        style={{
          left: `${(left ? hit.rect.x : hit.rect.x + hit.rect.w) * 100}%`,
          top: `${hit.rect.y * 100}%`,
          transform: `translate(${left ? "0" : "-100%"}, ${lift})`,
        }}
        data-testid="visual-parent-label"
        title={t("visual.selectParent", { name: label })}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      >
        <span aria-hidden="true">⠿ </span>
        {label}
      </button>
    </>
  );
}

export function VisualEditOverlay({
  active,
  iframeRef,
  frameVersion,
  screen,
  state,
  suppressReveal = false,
  suppressPopover = false,
  gameWindow = "",
  look,
  swaps,
}: {
  active: boolean;
  iframeRef: RefObject<HTMLIFrameElement>;
  frameVersion: string;
  screen: string;
  state: string;
  suppressReveal?: boolean;
  suppressPopover?: boolean;
  /** The window the preview gives the player; another one moves every frame. */
  gameWindow?: string;
  /** Counts what the stage should show; 0 while its player does not have it yet. */
  look: number;
  /** Looks handed to this player in place. */
  swaps: number;
}) {
  useI18n();
  const snapshot = useEditor((store) => store.snapshot);
  const visualSelectedId = useEditor((store) => store.visualSelectedId);
  const visualHelpRow = useEditor((store) => store.visualHelpRow);
  const visualHelpTab = useEditor((store) => store.visualHelpTab);
  const setVisualSelectedId = useEditor((store) => store.setVisualSelectedId);
  const setVisualHelpRow = useEditor((store) => store.setVisualHelpRow);
  const setVisualHelpTab = useEditor((store) => store.setVisualHelpTab);
  const visualOptionsTab = useEditor((store) => store.visualOptionsTab);
  const setVisualOptionsTab = useEditor((store) => store.setVisualOptionsTab);
  const visualCredits = useEditor((store) => store.visualCredits);
  const setVisualCredits = useEditor((store) => store.setVisualCredits);
  const [registry, setRegistry] = useState<VisualElementInfo[]>([]);
  const [rects, setRects] = useState<VisualElementHit[]>([]);
  const [layout, setLayout] = useState<VisualLayout | null>(null);
  const [hovered, setHovered] = useState<ResolvedVisual | null>(null);
  const [selected, setSelected] = useState<ResolvedVisual | null>(null);
  const [reverse, setReverse] = useState<VisualElementInfo | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
  // The look the frames belong to. Until the player has answered for the look
  // of now the stage pauses (#838ernaz): a drag from an old frame would write a
  // wrong place. The selection stays, dimmed; nothing on the stage reacts.
  const [framesFor, setFramesFor] = useState(0);
  const paused = supported !== false && (look === 0 || framesFor !== look);
  const pausedRef = useRef(paused);
  pausedRef.current = paused;
  // A press during a pause starts nothing, also when it ends after the pause.
  const pressTaken = useRef(false);
  const answeredSwaps = useRef(0);
  // A press on a save list that turned into a drag: the rows have no place to
  // write, so a hint by the frame says who places them (#d3eya88g).
  const listPress = useRef<{ clientX: number; clientY: number; dragged: boolean } | null>(null);
  const [listDragged, setListDragged] = useState(false);
  useEffect(() => setListDragged(false), [active, look, screen, state]);
  const [popoverOpen, setPopoverOpen] = useState(false);
  // The quick menu just left the dialogue box: a note with the way back (QA M3).
  const [outOfBox, setOutOfBox] = useState(false);
  // The note holds only while the bar still has a free place: "In the
  // dialogue box" in the panel puts it back as well.
  const barDragged = useEditor((state) => {
    const quick = state.snapshot?.theme?.quick_bar as { positioning?: unknown } | undefined;
    return quick?.positioning !== undefined && quick?.positioning !== null;
  });
  // The reverse highlight lives only while the field that lit it is focused
  // and mounted (#n4hp57nh): a new selection, another screen or leaving the
  // visual mode clears it. Reset during render, so a field of the new
  // selection that lights a path in its own effects still wins.
  const reverseKey = `${active ? 1 : 0}|${screen}|${selected?.hit.id ?? ""}`;
  const [reverseFor, setReverseFor] = useState(reverseKey);
  if (reverseFor !== reverseKey) {
    setReverseFor(reverseKey);
    if (reverse) setReverse(null);
  }
  const registryRef = useRef<VisualElementInfo[]>([]);
  const rectsRef = useRef<VisualElementHit[]>([]);
  const sendRef = useRef<
    | ((op: "elements" | "element_at", point?: { x: number; y: number }) => Promise<VisualResultPayload | null>)
    | null
  >(null);
  const overlayRef = useRef<HTMLDivElement>(null);
  const lastPoint = useRef<{ x: number; y: number } | null>(null);
  const hoverToken = useRef(0);
  const layoutRef = useRef<VisualLayout | null>(null);

  useEffect(() => {
    let cancelled = false;
    void loadVisualElements(snapshot?.theme ?? null, snapshot?.screens ?? null)
      .then((list) => {
        if (cancelled) return;
        registryRef.current = list;
        setRegistry(list);
      })
      .catch(() => {
        if (!cancelled) setRegistry([]);
      });
    return () => {
      cancelled = true;
    };
  }, [snapshot?.theme, snapshot?.screens]);

  useEffect(() => {
    registryRef.current = registry;
  }, [registry]);
  useEffect(() => {
    rectsRef.current = rects;
  }, [rects]);
  useEffect(() => {
    layoutRef.current = layout;
  }, [layout]);

  useEffect(() => {
    if (!active) {
      sendRef.current = null;
      setRects([]);
      setHovered(null);
      setSelected(null);
      setPopoverOpen(false);
      setSupported(null);
      return;
    }
    const frame = iframeRef.current;
    const win = frame?.contentWindow;
    if (!win) return;
    // A player brought in with the same look has the same frames: they stay.
    if (pausedRef.current) {
      setRects([]);
      setHovered(null);
      setReverse(null);
      setSupported(null);
    }
    let cancelled = false;
    let connected = false;
    let retry: number | undefined;
    let seq = 0;
    let revision = -1;
    const pending = new Map<
      number,
      { expected: ReturnType<typeof expectedFor>; resolve: (result: VisualResultPayload | null) => void; timer: number }
    >();
    function expectedFor(nextSeq: number) {
      return { seq: nextSeq, screen, state };
    }
    const send = (op: "elements" | "element_at", point?: { x: number; y: number }) => {
      if (cancelled) return Promise.resolve(null);
      const currentWin = iframeRef.current?.contentWindow;
      if (!currentWin) return Promise.resolve(null);
      const nextSeq = ++seq;
      const expected = expectedFor(nextSeq);
      return new Promise<VisualResultPayload | null>((resolve) => {
        const timer = window.setTimeout(() => {
          pending.delete(nextSeq);
          resolve(null);
        }, 1500);
        pending.set(nextSeq, { expected, resolve, timer });
        currentWin.postMessage(buildVisualQuery(nextSeq, op, point), "*");
      });
    };
    sendRef.current = send;

    const onMessage = (event: MessageEvent) => {
      if (event.source !== win) return;
      const data = event.data as {
        type?: string;
        visual_query?: number;
        seq?: number;
      } | null;
      if (!data) return;
      if (data.type === "vn-preview-capabilities") {
        connected = true;
        window.clearInterval(retry);
        retry = undefined;
        const answers = Number(data.visual_query ?? 0) >= VISUAL_QUERY_CAPABILITY;
        setSupported((before) => (answers ? (before === false ? null : before) : false));
        return;
      }
      const result = parseVisualResult(data);
      if (!result) return;
      const entry = pending.get(result.seq);
      if (!entry) return;
      if (!matchesVisualExpectation(result, entry.expected)) return;
      pending.delete(result.seq);
      window.clearTimeout(entry.timer);
      if (result.revision < revision) {
        entry.resolve(null);
        return;
      }
      revision = result.revision;
      entry.resolve(result);
    };

    window.addEventListener("message", onMessage);
    // A new page in the frame is a new player. Its revision counts from the
    // start again, so it must not be held against the count of the player
    // before it: its answers would all be dropped. What was asked of the old
    // player is not answered any more.
    const onFrameLoad = () => {
      if (cancelled) return;
      revision = -1;
      for (const entry of pending.values()) {
        window.clearTimeout(entry.timer);
        entry.resolve(null);
      }
      pending.clear();
      connected = false;
      if (retry === undefined) retry = window.setInterval(requestCapabilities, 250);
      requestCapabilities();
    };
    frame?.addEventListener("load", onFrameLoad);
    const requestCapabilities = () => {
      if (cancelled || connected) return;
      iframeRef.current?.contentWindow?.postMessage({ type: "preview_capabilities_request" }, "*");
    };
    requestCapabilities();
    // A preview iframe can still be navigating when the first request is sent
    // (or can reload while keeping the same window). Retry until it says what
    // it can do; no fixed timeout.
    retry = window.setInterval(requestCapabilities, 250);
    return () => {
      cancelled = true;
      if (retry !== undefined) window.clearInterval(retry);
      window.removeEventListener("message", onMessage);
      frame?.removeEventListener("load", onFrameLoad);
      for (const entry of pending.values()) {
        window.clearTimeout(entry.timer);
        entry.resolve(null);
      }
      pending.clear();
      sendRef.current = null;
    };
  }, [active, frameVersion, screen, state, iframeRef]);

  // The frames of the look the player has just been given. It takes one look a
  // frame and answers after drawing it, so after several looks in a row only as
  // many answers later is the last one drawn.
  const silent = supported === false;
  useEffect(() => {
    // A player without the visual query never answers.
    if (!active || look === 0 || silent) return;
    let stopped = false;
    void (async () => {
      let left = Math.min(4, Math.max(1, swaps - answeredSwaps.current));
      while (!stopped) {
        const result = await sendRef.current?.("elements");
        if (stopped) return;
        if (result?.op !== "elements") {
          // Not ready yet, or gone: asked again until it answers.
          await new Promise((resolve) => window.setTimeout(resolve, 50));
          continue;
        }
        left -= 1;
        if (left > 0) continue;
        answeredSwaps.current = swaps;
        if (result.layout) setLayout(result.layout);
        if (result.elements) setRects(result.elements);
        setSupported(true);
        setFramesFor(look);
        return;
      }
    })();
    return () => { stopped = true; };
  }, [active, frameVersion, look, screen, silent, state, swaps]);

  // What the pointer was over belongs to the look before.
  useEffect(() => {
    if (!paused) return;
    hoverToken.current += 1;
    setHovered(null);
  }, [paused]);
  // A long pause is explained; the first loading of a screen is not one.
  const longPause = useLongPause(paused && framesFor !== 0);

  // Another window for the same player: it lays the screen out again a frame or
  // more later, so it is asked for its frames until it has.
  const shownWindow = useRef(gameWindow);
  useEffect(() => {
    if (shownWindow.current === gameWindow) return;
    shownWindow.current = gameWindow;
    const before = layoutRef.current?.viewport.w;
    let stopped = false;
    void (async () => {
      for (let tries = 0; !stopped && tries < 100; tries += 1) {
        const result = await sendRef.current?.("elements");
        if (!stopped && result?.op === "elements" && result.layout && result.layout.viewport.w !== before) {
          setLayout(result.layout);
          if (result.elements) setRects(result.elements);
          // This player draws the cards too: they show the same window.
          stills.refresh();
          return;
        }
        await new Promise((resolve) => window.setTimeout(resolve, 100));
      }
    })();
    return () => { stopped = true; };
  }, [gameWindow]);

  useEffect(() => {
    rectsRef.current = rects;
    const rectChanged = (a: VisualElementHit["rect"], b: VisualElementHit["rect"]) =>
      a.x !== b.x || a.y !== b.y || a.w !== b.w || a.h !== b.h;
    if (visualSelectedId && (!selected || selected.hit.id !== visualSelectedId)) {
      const hit = rects.find((item) => item.id === visualSelectedId);
      if (hit) setSelected(resolveHit(hit, registryRef.current, rects));
      else if (selected) {
        // The newly selected element is not drawn (e.g. a hidden quick-bar
        // button): never leave the previous element's frame behind.
        setSelected(null);
        setPopoverOpen(false);
      }
    } else if (selected) {
      const hit = rects.find((item) => item.id === selected.hit.id);
      if (hit && rectChanged(hit.rect, selected.hit.rect)) {
        setSelected(resolveHit(hit, registryRef.current, rects));
      }
    }
    if (hovered) {
      const hit = rects.find((item) => item.id === hovered.hit.id);
      if (hit && rectChanged(hit.rect, hovered.hit.rect)) {
        setHovered(resolveHit(hit, registryRef.current, rects));
      }
    }
    if (!selected || rects.length === 0) return;
    // Preview hit lists can lag one render behind a theme edit (for example a
    // decoration just added or resized). Keep the selection while the element
    // still exists in the theme registry; only clear it when it is really gone.
    const stillInTheme = registryRef.current.some((element) => element.id === selected.hit.id);
    if (!rects.some((hit) => hit.id === selected.hit.id) && !stillInTheme) {
      setSelected(null);
      setPopoverOpen(false);
      if (visualSelectedId === selected.hit.id) setVisualSelectedId(null);
    }
    if (hovered && !rects.some((hit) => hit.id === hovered.hit.id)) setHovered(null);
  }, [rects, selected, hovered, registry, visualSelectedId, setVisualSelectedId]);

  const selectedHit = selected ? rects.find((item) => item.id === selected.hit.id) ?? selected.hit : null;
  useSelectedPlace(
    active && selected ? selected.element.move_fields.map((field) => field.path) : null,
    selectedHit ? selectedHit.place_rect ?? selectedHit.rect : null,
    layout,
  );

  useEffect(() => {
    if (!active) return;
    const onFocusPath = (event: Event) => {
      const detail = (event as CustomEvent<{ kind: "theme" | "screens"; path: string } | null>).detail;
      if (!detail) {
        setReverse(null);
        return;
      }
      setReverse(elementForPath(registryRef.current, detail.kind, detail.path, screen));
    };
    window.addEventListener("vn-visual-focus-path", onFocusPath);
    return () => window.removeEventListener("vn-visual-focus-path", onFocusPath);
  }, [active, screen]);

  useEffect(() => {
    if (!active) return;
    const onEscape = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.key !== "Escape") return;
      if ((event.target as HTMLElement | null)?.closest?.(".visual-popover")) return;
      if (!selected && !hovered) return;
      event.preventDefault();
      setSelected(null);
      setVisualSelectedId(null);
      setPopoverOpen(false);
      setHovered(null);
      setListDragged(false);
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  }, [active, selected, hovered]);

  function revealForm(element: VisualElementInfo) {
    const target = focusTargetForElement(element);
    if (!target) return;
    if (target.kind === "screens") {
      useEditor.setState({
        tab: "theme",
        requestedScreensField: target.path,
        requestedThemeField: null,
      });
    } else {
      useEditor.setState({
        tab: "theme",
        requestedThemeField: target.path,
        requestedScreensField: null,
      });
    }
  }

  function selectResolved(resolved: ResolvedVisual | null) {
    setSelected(resolved);
    setVisualSelectedId(resolved?.hit.id ?? null);
    setPopoverOpen(Boolean(resolved) && !suppressPopover);
    if (resolved && !suppressReveal) revealForm(resolved.element);
  }

  function closePopover() {
    setPopoverOpen(false);
    window.requestAnimationFrame(() => overlayRef.current?.focus({ preventScroll: true }));
  }

  function allSettings(element: VisualElementInfo) {
    setPopoverOpen(false);
    window.dispatchEvent(new CustomEvent("vn-open-all-settings", { detail: { owner: element.id, path: element.theme_paths[0] ?? element.screens_paths[0] ?? null } }));
  }

  function pointFromEvent(event: { clientX: number; clientY: number }) {
    const frame = iframeRef.current;
    if (!frame) return null;
    const box = frame.getBoundingClientRect();
    return clientToNormalized(event.clientX, event.clientY, box);
  }

  /** A press on a slot the game places itself (a save list). */
  function takeListPress(event: React.PointerEvent<HTMLDivElement>) {
    setListDragged(false);
    listPress.current = null;
    const point = paused || event.button !== 0 ? null : pointFromEvent(event);
    const slots = rectsRef.current.find((hit) => hit.id === "save.slots");
    if (!point || !slots || !isGamePlacedList(slots, registryRef.current)) return;
    if (itemAtPoint([slots.rect], point) == null) return;
    listPress.current = { clientX: event.clientX, clientY: event.clientY, dragged: false };
  }

  function followListPress(event: React.PointerEvent<HTMLDivElement>) {
    const press = listPress.current;
    if (!press || press.dragged || (event.buttons & 1) === 0) return;
    if (Math.hypot(event.clientX - press.clientX, event.clientY - press.clientY) < 4) return;
    press.dragged = true;
    setListDragged(true);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!active || paused) return;
    followListPress(event);
    const point = pointFromEvent(event);
    if (!point) return;
    lastPoint.current = point;
    const token = ++hoverToken.current;
    window.requestAnimationFrame(() => {
      if (!active || token !== hoverToken.current || !sendRef.current) return;
      void sendRef.current("element_at", point).then((result) => {
        if (cancelledHover(token) || !result || result.op !== "element_at") return;
        setHovered(resolveHit(result.element ?? null, registryRef.current, rectsRef.current));
      });
    });
  }

  function cancelledHover(token: number) {
    return token !== hoverToken.current;
  }

  function onPointerLeave() {
    hoverToken.current += 1;
    lastPoint.current = null;
    setHovered(null);
  }

  function onPointerDown(event: React.PointerEvent<HTMLDivElement>) {
    if (!active) return;
    overlayRef.current?.focus({ preventScroll: true });
    event.preventDefault();
  }

  function onClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!active || paused || !pressTaken.current) return;
    // A drag over the rows of a save list picks the row it began on.
    const point = pointFromEvent(listPress.current?.dragged ? listPress.current : event);
    if (!point || !sendRef.current) return;
    const ask = async () =>
      (await sendRef.current?.("element_at", point)) ??
      // The player asked was just replaced by one with the same look.
      (await new Promise((resolve) => window.setTimeout(resolve)), await sendRef.current?.("element_at", point));
    void ask().then((result) => {
      if (!result || result.op !== "element_at") return;
      const hit = result.element ?? null;
      const resolved = resolveHit(hit, registryRef.current, rectsRef.current);
      if (hit && resolved?.element.id === "help.rows" && hit.item_rects) {
        const row = helpRowAtPoint(hit.item_rects, point);
        if (row != null) {
          setVisualHelpRow({ section: hit.item_section ?? 0, row });
          setVisualHelpTab(hit.item_section ?? 0);
        }
      }
      selectResolved(resolved);
      if (hit && hit.id.startsWith("extras.credits") && hit.item_rects) {
        const entry = itemAtPoint(hit.item_rects, point);
        if (entry != null) setVisualCredits({ part: hit.item_section ?? 0, entry });
      }
      if (hit && resolved?.element.id === "help.tabs" && hit.item_rects) {
        const tab = helpRowAtPoint(hit.item_rects, point);
        if (tab != null) {
          setVisualHelpRow(null);
          setVisualHelpTab(tab);
        }
      }
      if (hit && resolved?.element.id === "options.tabs" && hit.item_rects) {
        const tab = itemAtPoint(hit.item_rects, point);
        if (tab != null) setVisualOptionsTab(tab);
      }
    });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!active) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setSelected(null);
      setVisualSelectedId(null);
      setPopoverOpen(false);
      setHovered(null);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      if (paused) return;
      const currentId = hovered?.hit.id ?? selected?.hit.id ?? null;
      // Story elements have no settings here yet, so Tab skips them.
      const selectable = rectsRef.current.filter((hit) => resolveHit(hit, registryRef.current));
      const next = cycleElement(selectable, currentId, event.shiftKey ? -1 : 1);
      if (!next) return;
      setHovered(resolveHit(next, registryRef.current, rectsRef.current));
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && hovered) {
      event.preventDefault();
      selectResolved(hovered);
    }
  }

  if (!active) return null;
  const helpRowsHit = screen === "help" && visualHelpRow
    ? rects.find((hit) => hit.id === "help.rows") ?? (selected?.element.id === "help.rows" ? selected.hit : null)
    : null;
  const selectedHelpRow = helpRowsHit && visualHelpRow && helpRowsHit.item_rects &&
    (helpRowsHit.item_section == null || helpRowsHit.item_section === visualHelpRow.section)
      ? helpRowIndex(helpRowsHit.item_rects.length, visualHelpRow.row)
      : null;
  const selectedHelpRect = selectedHelpRow != null && helpRowsHit?.item_rects ? helpRowsHit.item_rects[selectedHelpRow] : null;
  const creditsHit = visualCredits
    ? rects.find((hit) => hit.id.startsWith("extras.credits.") && hit.item_rects && hit.item_section === visualCredits.part) ??
      (selected?.hit.id.startsWith("extras.credits.") && selected.hit.item_rects ? selected.hit : null)
    : null;
  const selectedCreditsRow = creditsHit && visualCredits && creditsHit.item_rects
    ? itemIndex(creditsHit.item_rects.length, visualCredits.entry)
    : null;
  const selectedCreditsRect = selectedCreditsRow != null && creditsHit?.item_rects ? creditsHit.item_rects[selectedCreditsRow] : null;
  const optionsTabsHit = screen === "settings"
    ? rects.find((hit) => hit.id === "options.tabs" && hit.item_rects) ??
      (selected?.hit.id === "options.tabs" && selected.hit.item_rects ? selected.hit : null)
    : null;
  const selectedOptionsTab = optionsTabsHit && selected?.element.id === "options.tabs" && optionsTabsHit.item_rects
    ? itemIndex(optionsTabsHit.item_rects.length, visualOptionsTab)
    : null;
  const selectedOptionsRect = selectedOptionsTab != null && optionsTabsHit?.item_rects
    ? optionsTabsHit.item_rects[selectedOptionsTab]
    : null;
  const selectedOutlineHit = selectedHelpRect ? helpRowsHit! : selected?.hit;
  // A selected tab of Help: the strip keeps its frame, the tab gets the item style.
  const helpTabsHit = selected?.element.id === "help.tabs" ? rects.find((hit) => hit.id === "help.tabs") ?? selected.hit : null;
  const selectedHelpTab = helpTabsHit?.item_rects ? itemIndex(helpTabsHit.item_rects.length, visualHelpTab) : null;
  const selectedHelpTabRect = selectedHelpTab != null && helpTabsHit?.item_rects ? helpTabsHit.item_rects[selectedHelpTab] : null;
  const selectedItem = Boolean(selected && isListItemElement(selected.element.id));
  const selectedOutlineLabel = selectedHelpRect
    ? visualElementLabel(registryRef.current.find((element) => element.id === "help.rows") ?? selected!.element)
    : selected ? visualElementLabel(selected.element) : "";
  const showOutOfBox = outOfBox && barDragged && selected?.element.id === "game.quick.inline";
  const parent = movableParent(selected, registryRef.current, rects);
  const listHintAt = listDragged && !paused
    ? selected && isSlotOwner(selected.hit.id) ? selected.hit.rect : rects.find((hit) => hit.id === "save.slots")?.rect ?? null
    : null;
  // The quick menu is taken hold of at once: over the dialogue box it stands in,
  // from one of its own buttons, or with nothing selected (#7auctwe3).
  const quick = selected && selected.element.id !== "game.dialogue.box" && !selected.element.id.startsWith("game.quick.button.")
    ? null
    : resolveHit(rects.find((hit) => hit.id === "game.quick.inline") ?? null, registryRef.current, rects);
  const reverseHit = reverse
    ? rects.find((hit) => hit.id === reverse.id) ?? null
    : null;
  return (
    <div
      ref={overlayRef}
      className={`visual-overlay active${paused ? " paused" : ""}`}
      tabIndex={0}
      role="application"
      aria-label={t("visual.overlayLabel")}
      data-testid="visual-overlay"
      data-visual-player={paused ? "waiting" : "ready"}
      data-visual-supported={supported === false ? "0" : paused ? "pending" : "1"}
      data-visual-layout={layout ? layout.scaling : ""}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      onPointerDownCapture={(event) => {
        pressTaken.current = !paused;
        takeListPress(event);
      }}
      onPointerDown={onPointerDown}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {supported === false && (
        <div className="visual-note" data-testid="visual-unsupported">
          {t("visual.templateTooOld")}
        </div>
      )}
      {!paused && reverse && reverseHit && (
        <FaceOutline
          hit={reverseHit}
          label={visualElementLabel(reverse)}
          className="reverse"
          testId="visual-outline-reverse"
        />
      )}
      {selected && selectedOutlineHit && (
        <FaceOutline
          hit={selectedOutlineHit}
          label={selectedOutlineLabel}
          className={selectedItem ? "selected item" : "selected"}
          testId="visual-outline-selected"
        />
      )}
      {selectedCreditsRow != null && selectedCreditsRect && (
        <ItemFrame rect={selectedCreditsRect} testId="visual-outline-row" index={selectedCreditsRow} />
      )}
      {selectedHelpRow != null && selectedHelpRect && (
        <ItemFrame rect={selectedHelpRect} testId="visual-outline-row" index={selectedHelpRow} />
      )}
      {selectedHelpTab != null && selectedHelpTabRect && (
        <ItemFrame rect={selectedHelpTabRect} testId="visual-outline-tab" index={selectedHelpTab} />
      )}
      {selectedOptionsTab != null && selectedOptionsRect && (
        <div
          className="visual-item-frame"
          style={{
            left: `${selectedOptionsRect.x * 100}%`,
            top: `${selectedOptionsRect.y * 100}%`,
            width: `${selectedOptionsRect.w * 100}%`,
            height: `${selectedOptionsRect.h * 100}%`,
          }}
          data-testid="visual-outline-row"
          data-visual-row={selectedOptionsTab}
          data-visual-options-tab={selectedOptionsTab}
        />
      )}
      {!paused && parent && (
        <ParentFrame hit={parent.hit} child={selected!.hit} label={visualElementLabel(parent.element)} onSelect={() => selectResolved(parent)} />
      )}
      {longPause && (
        <div className="visual-note" role="status" data-testid="visual-updating">{t("visual.updating")}</div>
      )}
      {selected && (
        <DragHandles
          active={active}
          paused={paused}
          // A plain click on the selected quick menu chooses the button under it.
          clickThrough={selected.element.id === "options.tabs" || selected.element.id === "game.quick.inline"}
          element={selected.element}
          hit={selected.hit}
          layout={layout}
          others={rects.filter((hit) => hit.id !== selected.hit.id && hit.source !== "scene").map((hit) => hit.rect)}
          iframeRef={iframeRef}
          showReset={!showOutOfBox}
          onCommit={(patches) => {
            const theme = useEditor.getState().snapshot?.theme;
            if (takesQuickBarOutOfBox(selected.element.id, theme as never, patches)) setOutOfBox(true);
          }}
        />
      )}
      {quick && (
        <DragHandles
          active={active}
          paused={paused}
          grabOnly
          element={quick.element}
          hit={quick.hit}
          layout={layout}
          others={rects.filter((hit) => hit.id !== quick.hit.id && !hit.id.startsWith("game.quick.button.") && hit.source !== "scene").map((hit) => hit.rect)}
          iframeRef={iframeRef}
          onCommit={(patches) => {
            const theme = useEditor.getState().snapshot?.theme;
            if (takesQuickBarOutOfBox(quick.element.id, theme as never, patches)) setOutOfBox(true);
            selectResolved(quick);
          }}
        />
      )}
      {listHintAt && (
        <span
          className={`visual-drag-hint shown${listHintAt.y < 0.16 ? " below" : ""}`}
          style={{ left: `${(listHintAt.x + listHintAt.w) * 100}%`, top: `${(listHintAt.y < 0.16 ? listHintAt.y + listHintAt.h : listHintAt.y) * 100}%` }}
          role="status"
          data-testid="visual-list-hint"
        >
          {t("visual.slotListPlace")}
        </span>
      )}
      {showOutOfBox && (
        <div className="visual-note visual-undo-note" role="status" data-testid="visual-quick-note">
          <span>{t("visual.quickOutOfBox")}</span>
          <button
            type="button"
            className="small"
            data-testid="visual-quick-note-undo"
            onPointerDown={(event) => event.stopPropagation()}
            onClick={(event) => {
              event.stopPropagation();
              setOutOfBox(false);
              commitThemePatches(useEditor.getState(), [...QUICK_BACK_IN_BOX]);
            }}
          >
            {t("visual.quickBackInBox")}
          </button>
        </div>
      )}
      {!paused && hovered && hovered.hit.id !== selected?.hit.id && (
        <FaceOutline
          hit={hovered.hit}
          label={visualElementLabel(hovered.element)}
          className="hover"
          testId="visual-outline-hover"
        />
      )}
      {popoverOpen && selected && (
        <VisualPopover
          element={selected.element}
          hit={selected.hit}
          rects={rects}
          overlayRef={overlayRef}
          onClose={closePopover}
          onAllSettings={allSettings}
        />
      )}
    </div>
  );
}
