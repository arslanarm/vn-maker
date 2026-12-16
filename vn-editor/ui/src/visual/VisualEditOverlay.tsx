import { useEffect, useRef, useState, type RefObject } from "react";
import { t } from "../i18n";
import { useEditor } from "../store";
import {
  VISUAL_QUERY_CAPABILITY,
  buildVisualQuery,
  clientToNormalized,
  cycleElement,
  elementForPath,
  focusTargetForElement,
  matchesVisualExpectation,
  parseVisualResult,
  resolveHit,
} from "./protocol";
import { loadVisualElements } from "./registry";
import { DragHandles } from "./DragHandles";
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

export function visualElementLabel(element: VisualElementInfo): string {
  const id = element.id;
  let key = "visual.name.element";
  if (id.startsWith("title.background")) key = "visual.name.title.background";
  else if (id.startsWith("title.logo")) key = "visual.name.title.logo";
  else if (id.startsWith("title.title")) key = "visual.name.title.title";
  else if (id.startsWith("title.subtitle")) key = "visual.name.title.subtitle";
  else if (id.startsWith("title.button")) key = "visual.name.title.buttons";
  else if (id.startsWith("title.version_label")) key = "visual.name.title.version_label";
  else if (id.startsWith("title.decoration")) key = "visual.name.title.decoration";
  else if (id.startsWith("title.music")) key = "visual.name.title.music";
  else if (id.startsWith("game.dialogue.box")) key = "visual.name.game.dialogue.box";
  else if (id.startsWith("game.dialogue.name")) key = "visual.name.game.dialogue.name";
  else if (id.startsWith("game.dialogue.text")) key = "visual.name.game.dialogue.text";
  else if (id.startsWith("game.dialogue.continue")) key = "visual.name.game.dialogue.continue";
  else if (id.startsWith("game.dialogue.adv")) key = "visual.name.game.dialogue.adv";
  else if (id.startsWith("game.choice")) key = "visual.name.game.choices";
  else if (id.startsWith("game.quick.inline")) key = "visual.name.game.quick.inline";
  else if (id.startsWith("game.quick.drawer")) key = "visual.name.game.quick.drawer";
  else if (id.startsWith("game.toast")) key = "visual.name.game.toast";
  else if (id.startsWith("game.hotspots")) key = "visual.name.game.hotspots.overlay";
  else if (id.startsWith("menus.background")) key = "visual.name.menus.background";
  else if (id.startsWith("menus.heading")) key = "visual.name.menus.heading";
  else if (id.startsWith("menus.hint")) key = "visual.name.menus.hint";
  else if (id.startsWith("menus.chrome.close_button")) key = "visual.name.menus.chrome.close_button";
  else if (id.startsWith("menus.chrome.backdrop") || id.startsWith("menus.backdrop")) key = "visual.name.menus.chrome.backdrop";
  else if (id.startsWith("menus.button")) key = "visual.name.menus.buttons";
  else if (id.startsWith("menus.slider")) key = "visual.name.menus.slider";
  else if (id.startsWith("menus.checkbox")) key = "visual.name.menus.checkbox";
  else if (id.startsWith("options.tabs")) key = "visual.name.options.tabs";
  else if (id.startsWith("save.slots")) key = "visual.name.save.slots";
  else if (id.startsWith("help.tabs")) key = "visual.name.help.tabs";
  else if (id.startsWith("help.rows")) key = "visual.name.help.rows";
  else if (id.startsWith("extras.tabs")) key = "visual.name.extras.tabs";
  else if (id.startsWith("extras.jukebox")) key = "visual.name.extras.jukebox";
  else if (id.startsWith("extras.achievements")) key = "visual.name.extras.achievements";
  else if (id.startsWith("extras.credits")) key = "visual.name.extras.credits";
  else if (id.startsWith("splash.background")) key = "visual.name.splash.background";
  else if (id.startsWith("splash.text")) key = "visual.name.splash.text";
  return t(key as Parameters<typeof t>[0]);
}

export function VisualEditToggle() {
  const active = useEditor((state) => state.visualEditMode);
  const setVisualEditMode = useEditor((state) => state.setVisualEditMode);
  return (
    <button
      type="button"
      className={active ? "small active" : "small"}
      data-testid="visual-edit-toggle"
      aria-pressed={active}
      title={t("visual.editModeTitle")}
      onClick={() => setVisualEditMode(!active)}
    >
      {t("visual.editMode")}
    </button>
  );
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
      <div className="visual-tag" style={labelStyle(hit)} data-testid={`${testId}-label`}>
        {label}
      </div>
    </>
  );
}

export function VisualEditOverlay({
  active,
  iframeRef,
  frameVersion,
  screen,
  state,
}: {
  active: boolean;
  iframeRef: RefObject<HTMLIFrameElement>;
  frameVersion: string;
  screen: string;
  state: string;
}) {
  const snapshot = useEditor((store) => store.snapshot);
  const visualSelectedId = useEditor((store) => store.visualSelectedId);
  const setVisualSelectedId = useEditor((store) => store.setVisualSelectedId);
  const [registry, setRegistry] = useState<VisualElementInfo[]>([]);
  const [rects, setRects] = useState<VisualElementHit[]>([]);
  const [layout, setLayout] = useState<VisualLayout | null>(null);
  const [hovered, setHovered] = useState<ResolvedVisual | null>(null);
  const [selected, setSelected] = useState<ResolvedVisual | null>(null);
  const [reverse, setReverse] = useState<VisualElementInfo | null>(null);
  const [supported, setSupported] = useState<boolean | null>(null);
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
      setSupported(null);
      return;
    }
    const frame = iframeRef.current;
    const win = frame?.contentWindow;
    if (!win) return;
    setRects([]);
    setHovered(null);
    setSelected(null);
    setReverse(null);
    setSupported(null);
    let cancelled = false;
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

    const requestElements = () => {
      void send("elements").then((result) => {
        if (cancelled || !result || result.op !== "elements") return;
        if (result.revision < revision) return;
        revision = result.revision;
        setSupported(true);
        if (result.layout) setLayout(result.layout);
        if (result.elements) setRects(result.elements);
      });
    };

    const onMessage = (event: MessageEvent) => {
      if (event.source !== win) return;
      const data = event.data as {
        type?: string;
        visual_query?: number;
        seq?: number;
      } | null;
      if (!data) return;
      if (data.type === "vn-preview-capabilities") {
        const ok = Number(data.visual_query ?? 0) >= VISUAL_QUERY_CAPABILITY;
        if (!ok) setSupported(false);
        else requestElements();
        return;
      }
      if (data.type === "vn-preview-ready") {
        requestElements();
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
    win.postMessage({ type: "preview_capabilities_request" }, "*");
    requestElements();
    return () => {
      cancelled = true;
      window.removeEventListener("message", onMessage);
      for (const entry of pending.values()) {
        window.clearTimeout(entry.timer);
        entry.resolve(null);
      }
      pending.clear();
      sendRef.current = null;
    };
  }, [active, frameVersion, screen, state, iframeRef]);

  useEffect(() => {
    rectsRef.current = rects;
    if (visualSelectedId && (!selected || selected.hit.id !== visualSelectedId)) {
      const hit = rects.find((item) => item.id === visualSelectedId);
      if (hit) setSelected(resolveHit(hit, registryRef.current));
    }
    if (!selected) return;
    if (!rects.some((hit) => hit.id === selected.hit.id)) {
      setSelected(null);
      if (visualSelectedId === selected.hit.id) setVisualSelectedId(null);
    }
    if (hovered && !rects.some((hit) => hit.id === hovered.hit.id)) setHovered(null);
  }, [rects, selected, hovered, registry, visualSelectedId, setVisualSelectedId]);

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
      if (!selected && !hovered) return;
      event.preventDefault();
      setSelected(null);
      setVisualSelectedId(null);
      setHovered(null);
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
    if (resolved) revealForm(resolved.element);
  }

  function pointFromEvent(event: { clientX: number; clientY: number }) {
    const frame = iframeRef.current;
    if (!frame) return null;
    const box = frame.getBoundingClientRect();
    return clientToNormalized(event.clientX, event.clientY, box);
  }

  function onPointerMove(event: React.PointerEvent<HTMLDivElement>) {
    if (!active) return;
    const point = pointFromEvent(event);
    if (!point) return;
    lastPoint.current = point;
    const token = ++hoverToken.current;
    window.requestAnimationFrame(() => {
      if (!active || token !== hoverToken.current || !sendRef.current) return;
      void sendRef.current("element_at", point).then((result) => {
        if (cancelledHover(token) || !result || result.op !== "element_at") return;
        setHovered(resolveHit(result.element ?? null, registryRef.current));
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
    if (!active) return;
    const point = pointFromEvent(event);
    if (!point || !sendRef.current) return;
    void sendRef.current("element_at", point).then((result) => {
      if (!result || result.op !== "element_at") return;
      const resolved = resolveHit(result.element ?? null, registryRef.current);
      selectResolved(resolved);
    });
  }

  function onKeyDown(event: React.KeyboardEvent<HTMLDivElement>) {
    if (!active) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setSelected(null);
      setVisualSelectedId(null);
      setHovered(null);
      return;
    }
    if (event.key === "Tab") {
      event.preventDefault();
      const currentId = hovered?.hit.id ?? selected?.hit.id ?? null;
      const next = cycleElement(rectsRef.current, currentId, event.shiftKey ? -1 : 1);
      if (!next) return;
      setHovered(resolveHit(next, registryRef.current));
      return;
    }
    if ((event.key === "Enter" || event.key === " ") && hovered) {
      event.preventDefault();
      selectResolved(hovered);
    }
  }

  if (!active) return null;
  const reverseHit = reverse
    ? rects.find((hit) => hit.id === reverse.id) ?? null
    : null;
  return (
    <div
      ref={overlayRef}
      className="visual-overlay active"
      tabIndex={0}
      role="application"
      aria-label={t("visual.overlayLabel")}
      data-testid="visual-overlay"
      data-visual-supported={supported === null ? "pending" : supported ? "1" : "0"}
      data-visual-layout={layout ? layout.scaling : ""}
      onPointerMove={onPointerMove}
      onPointerLeave={onPointerLeave}
      onPointerDown={onPointerDown}
      onClick={onClick}
      onKeyDown={onKeyDown}
    >
      {supported === false && (
        <div className="visual-note" data-testid="visual-unsupported">
          {t("visual.templateTooOld")}
        </div>
      )}
      {reverse && reverseHit && (
        <FaceOutline
          hit={reverseHit}
          label={visualElementLabel(reverse)}
          className="reverse"
          testId="visual-outline-reverse"
        />
      )}
      {selected && (
        <FaceOutline
          hit={selected.hit}
          label={visualElementLabel(selected.element)}
          className="selected"
          testId="visual-outline-selected"
        />
      )}
      {selected && (
        <DragHandles
          active={active}
          element={selected.element}
          hit={selected.hit}
          layout={layout}
          others={rects.filter((hit) => hit.id !== selected.hit.id).map((hit) => hit.rect)}
          iframeRef={iframeRef}
        />
      )}
      {hovered && (
        <FaceOutline
          hit={hovered.hit}
          label={visualElementLabel(hovered.element)}
          className="hover"
          testId="visual-outline-hover"
        />
      )}
    </div>
  );
}
