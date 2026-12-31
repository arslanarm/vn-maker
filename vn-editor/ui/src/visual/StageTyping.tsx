import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { AssetThumb } from "../components/AssetPicker";
import { t } from "../i18n";
import { characterName } from "../scene/moments";
import { useEditor } from "../store";
import { setSceneStepIndex } from "../v2/stage";
import { FormatControls } from "./StageFormat";
import { barPlace } from "./stageFormatModel";
import { StageFonts } from "./stageFonts";
import { lineStep, setLineText, setSpeaker, splitLineStep } from "./stageLines";
import { measureShown as measureWith, onSeveralPages } from "./stagePages";
import { parseLine, replaceText, writeLine } from "./stageRich";
import { useStage } from "./stageSession";
import type { StageTextMetrics } from "./stageText";
import type { StageFrame } from "./gameFrame";
import { StageMenu } from "./StageMenu";
import { StageTextField } from "./StageTextField";
import { typeAhead, type HeldKey } from "./typeAhead";
import type { VisualRect } from "./types";

const fonts = new StageFonts();

/** The line as the player on the stage shows it now (see `measureWith`). */
const measureShown = (source: string, hide: boolean, stale?: () => boolean) =>
  measureWith(async (hidden) => (await useStage.getState().client?.text(hidden)) ?? null, source, hide, stale);

/** The line with held keys typed at its end, for a line that is typed in the
 * panel instead: letters and Backspace, no new lines. */
export function withHeld(source: string, keys: readonly HeldKey[]): string {
  let doc = parseLine(source);
  if (!doc) return source;
  for (const key of keys) {
    const end = doc.text.length;
    if (key.kind === "text") doc = replaceText(doc, end, end, key.text);
    else if (key.kind === "backspace" && end > 0) doc = replaceText(doc, end - 1, end, "");
  }
  return writeLine(doc);
}

/** The stage won't type this line after all: the keys held for it go into it.
 * False when there were none. */
export function keepHeld(sceneId: string, stepId: string): boolean {
  const held = typeAhead.take();
  if (held.length === 0) return false;
  useEditor.getState().mutateProject((current) => {
    const text = lineStep(current, sceneId, stepId)?.text;
    return text === undefined ? current : setLineText(current, sceneId, stepId, withHeld(text, held));
  });
  return true;
}

/** Why a line is typed in the panel instead. */
export type LineFallback = "tags" | "pages" | "font" | "place";

const percent = (rect: VisualRect): CSSProperties => ({
  left: `${rect.x * 100}%`,
  top: `${rect.y * 100}%`,
  width: `${rect.w * 100}%`,
  height: `${rect.h * 100}%`,
});

/** Typing a line on the stage: the field over the player's letters, the
 * formatting bar above the box and the speaker on the name plate. */
export function StageTyping({
  sceneId,
  stepId,
  start,
  frame,
  box,
  onClose,
  onFallback,
  onNext,
  onMeasured,
}: {
  sceneId: string;
  stepId: string;
  start: { x: number; y: number } | { offset: number };
  frame: StageFrame;
  /** The dialogue box on the stage, to keep the bar off the line. */
  box: VisualRect | null;
  onClose: () => void;
  /** `afterHeld`: held letters went into the line, typing goes on after them. */
  onFallback: (reason: LineFallback, afterHeld: boolean) => void;
  /** Enter made the next line (at step `index`): type there. */
  onNext: (stepId: string, index: number) => void;
  /** Where the player has the line's rows now: its frame follows the typing. */
  onMeasured: (metrics: StageTextMetrics) => void;
}) {
  // Typed in the panel instead: the keys held for this line go into it.
  const fallBack = (reason: LineFallback) => {
    const typed = openedWith.current !== null && openedWith.current !== source;
    const held = keepHeld(sceneId, stepId);
    // Words that began here and go on in the panel are one step in Undo.
    if (held || typed) useEditor.getState().joinNextEdit();
    onFallback(reason, held);
  };
  const client = useStage((state) => state.client);
  const captionText = useStage((state) => state.captionText);
  const project = useEditor((state) => state.snapshot?.project);
  const step = project ? lineStep(project, sceneId, stepId) : null;
  const source = step?.text ?? "";
  const [metrics, setMetrics] = useState<StageTextMetrics | null>(null);
  const [closing, setClosing] = useState(false);
  const textField = useStage((state) => state.textField);
  const opened = useRef(false);
  /** The line as the field took it: null until it opens. */
  const openedWith = useRef<string | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const [below, setBelow] = useState(false);

  useEffect(() => {
    let cancelled = false;
    if (parseLine(source) === null) {
      fallBack("tags");
      return;
    }
    // An older player has no caption text rect: type the caption in the panel.
    if (step?.type === "line" && step.presentation === "caption" && !captionText) {
      fallBack("place");
      return;
    }
    void measureShown(source, false, () => cancelled).then((answer) => {
      if (cancelled) return;
      // An older player may show the line differently (with its ADV quotes
      // in the source): the field would not sit on it.
      if (!answer || answer.source !== source) fallBack("place");
      else if (onSeveralPages(answer)) fallBack("pages");
      else {
        opened.current = true;
        openedWith.current = source;
        setMetrics(answer);
        onMeasured(answer);
      }
    });
    return () => { cancelled = true; };
    // Measured once per line; later edits are the field's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stepId]);

  // The line was removed (undo of the Enter that made it).
  useEffect(() => {
    if (opened.current && !step) onClose();
  }, [step, onClose]);

  // The player may move the line after an edit: ADV centres its block on the
  // lines, a new speaker brings a name plate. Follow it once it has redrawn.
  const remeasure = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!metrics) return;
    let superseded = false;
    window.clearTimeout(remeasure.current);
    remeasure.current = window.setTimeout(() => {
      // Hidden again: an edit reloads the line and shows the player's letters.
      void measureShown(source, true, () => superseded).then((answer) => {
        if (superseded || !answer || answer.source !== source) return;
        // Typed past one page: the field can't show the rest where the
        // player draws it, so the line goes to the panel (QA F5).
        if (onSeveralPages(answer)) {
          fallBack("pages");
          return;
        }
        onMeasured(answer);
        const moved = (["x", "y", "w"] as const).some((key) => Math.abs(answer.rect[key] - metrics.rect[key]) > 1e-4) ||
          answer.font.baseline !== metrics.font.baseline ||
          JSON.stringify(answer.name_rect) !== JSON.stringify(metrics.name_rect);
        if (moved) setMetrics(answer);
      });
    }, 250);
    return () => {
      // A later edit or the field closing: this answer is nobody's any more.
      superseded = true;
      window.clearTimeout(remeasure.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, step?.speaker, step?.presentation, step?.caption_style]);

  /** Stop typing once the player shows what was typed: no jump at the end. */
  const close = () => {
    if (closing) return;
    setClosing(true);
    const now = useEditor.getState().snapshot?.project;
    void measureShown((now && lineStep(now, sceneId, stepId)?.text) ?? "", true).then(onClose);
  };

  const nameRect = metrics?.name_rect ?? null;
  const lineTop = metrics ? Math.min(box?.y ?? metrics.rect.y, metrics.rect.y, nameRect?.y ?? 1) : 1;
  const lineBottom = metrics ? Math.max(box ? box.y + box.h : 0, metrics.rect.y + metrics.rect.h) : 1;
  const anchor = textField?.x ?? (metrics ? metrics.rect.x + metrics.rect.w / 2 : 0.5);
  // Placed in pixels once the bar's size is known (it changes with the
  // language and with More).
  useLayoutEffect(() => {
    const node = bar.current;
    const stage = node?.parentElement;
    if (!node || !stage) return;
    const place = () => {
      const tag = stage.querySelector<HTMLElement>(".stage-outline.selected .stage-tag");
      const stageBox = stage.getBoundingClientRect();
      const tagBox = tag?.getBoundingClientRect();
      const avoid = tagBox && tagBox.width > 0 && tagBox.height > 0
        ? { left: tagBox.left - stageBox.left, top: tagBox.top - stageBox.top, width: tagBox.width, height: tagBox.height }
        : undefined;
      const spot = barPlace({
        stage: { width: stage.clientWidth, height: stage.clientHeight },
        bar: { width: node.offsetWidth, height: node.offsetHeight },
        x: anchor,
        top: lineTop,
        bottom: lineBottom,
        avoid,
      });
      node.style.left = `${spot.left}px`;
      node.style.top = `${spot.top}px`;
      node.style.visibility = "visible";
      setBelow(spot.below);
    };
    place();
    const observer = new ResizeObserver(place);
    observer.observe(stage);
    return () => observer.disconnect();
  });

  if (!client || !metrics || !step || !project) return null;
  return (
    <>
      <StageTextField
        client={client}
        fonts={fonts}
        metrics={metrics}
        source={source}
        frame={frame}
        start={start}
        onChange={(text) => useEditor.getState().mutateProject((current) => setLineText(current, sceneId, stepId, text))}
        onEnter={(first, second) => {
          const store = useEditor.getState();
          const current = store.snapshot?.project;
          const split = current && splitLineStep(current, sceneId, stepId, first, second);
          if (!split) return;
          store.endHistoryGroup();
          store.mutateProject(() => split.project);
          const index = split.project.scenes[sceneId].steps.findIndex((item) => item.id === split.stepId);
          setSceneStepIndex(index);
          onNext(split.stepId, index);
        }}
        onClose={close}
        onFallback={fallBack}
        takeHeld={() => typeAhead.take()}
        onApi={(api) => useStage.setState({ textField: api ? { api, state: {}, wait: 0, words: false, x: 0.5 } : null })}
        onSelect={({ style, wait, words, x }) => {
          const current = useStage.getState().textField;
          if (current) useStage.setState({ textField: { ...current, state: style, wait, words, x } });
        }}
      />
      {nameRect && <SpeakerChip rect={nameRect} sceneId={sceneId} stepId={stepId} speaker={step.speaker ?? null} />}
      {textField && (
        <div ref={bar} className={`stage-format-place${below ? " below" : ""}`} style={{ visibility: "hidden" }}>
          <FormatControls state={textField.state} edit={(change, options) => textField.api.edit(change, options)} wait={textField.wait} words={textField.words} variant="bar" />
        </div>
      )}
    </>
  );
}

/** A small picture of who speaks: the character's first expression. */
function SpeakerFace({ project, id }: { project: NonNullable<ReturnType<typeof useEditor.getState>["snapshot"]>["project"]; id: string | null }) {
  const asset = id ? Object.values(project.characters[id]?.expressions ?? {})[0] : undefined;
  return (
    <span className="stage-speaker-face" aria-hidden="true">
      {asset ? <AssetThumb asset={{ path: asset, kind: asset.endsWith(".anim.json") ? "animation" : "image", bytes: 0 }} lazy /> : null}
    </span>
  );
}

/** Click the name plate to change who says the line. */
function SpeakerChip({ rect, sceneId, stepId, speaker }: { rect: VisualRect; sceneId: string; stepId: string; speaker: string | null }) {
  const project = useEditor((state) => state.snapshot?.project);
  const [open, setOpen] = useState(false);
  if (!project) return null;
  const who = speaker ? characterName(project, speaker) : t("stage.narration");
  const choose = (next: string | null) => {
    setOpen(false);
    if (next !== speaker) useEditor.getState().mutateProject((current) => setSpeaker(current, sceneId, stepId, next));
  };
  return (
    <div className="stage-speaker on-plate" style={percent(rect)}>
      <button
        type="button"
        className="stage-speaker-button"
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-label={t("stage.speakerOf", { name: who })}
        data-testid="stage-speaker"
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => setOpen(!open)}
      >
      </button>
      {open && (
        <StageMenu role="listbox" label={t("stage.speaker")} testId="stage-speaker-menu" onClose={() => setOpen(false)}>
          {[...Object.keys(project.characters ?? {}), null].map((id) => (
            <li key={id ?? "-"}>
              <button type="button" role="option" className="stage-speaker-option" aria-selected={id === speaker} onMouseDown={(event) => event.preventDefault()} onClick={() => choose(id)}>
                <SpeakerFace project={project} id={id} />
                <span>{id ? characterName(project, id) : t("stage.noName")}</span>
              </button>
            </li>
          ))}
        </StageMenu>
      )}
    </div>
  );
}
