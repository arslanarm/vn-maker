import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type KeyboardEvent, type PointerEvent as ReactPointerEvent, type RefObject } from "react";
import { assetDisplayName } from "../project/assetNames";
import { previewFor } from "../assets/preview";
import { errorMessage } from "../errors";
import { t, tp } from "../i18n";
import { useI18n } from "../I18nProvider";
import { characterName, ghostLineAt } from "../scene/moments";
import { themeForEditing } from "../theme/defaults";
import { stageFrame } from "./gameFrame";
import { ghostLineRect } from "./ghostLine";
import type { VisualStateAt } from "../scene/visual-state";
import { useEditor } from "../store";
import { getSceneExitSelected, setSceneExitSelected, setSceneStepIndex, useSceneExitSelected } from "../v2/stage";
import { swallowNextClick } from "./clickGuard";
import { putHere } from "./selectedStep";
import { DragHandles } from "./DragHandles";
import { useLongPause } from "./useLongPause";
import { useSelectedPlace } from "./useSelectedPlace";
import { visualElementLabel } from "./elementLabel";
import { clientToNormalized, resolveHit } from "./protocol";
import { loadVisualElements } from "./registry";
import { parseStageCapabilities, StageClient, stageMode } from "./stageProtocol";
import { choiceKey } from "./answerFit";
import { homeOnStage, StageAnswers } from "./StageAnswers";
import { StageQuestion } from "./StageQuestion";
import { ChoiceHint, StageTag } from "./StageTag";
import { answersInRow } from "./stageTagPlace";
import { answers, buttonsOf, choiceHome, removeAnswer, setAnswerText } from "./stageChoices";
import { lineStep, removeStep } from "./stageLines";
import { answerRemovedNote, currentCharacter, importOntoStage, moveCharacter, moveInsert, undoNote, useStage } from "./stageSession";
import { panelCaret } from "./stagePages";
import { scrubModeFor } from "./effectTarget";
import { hotspotsStepIsEmpty } from "../scene/hotspot-edit";
import { keepHeld, StageTyping, type LineFallback } from "./StageTyping";
import { typeAhead } from "./typeAhead";
import { keepsTyping, STAGE_LEAVE_EVENT, startsElsewhere, waitPlace, type TypingAt } from "./stageLeave";
import { askAction } from "./stageAsk";
import { DIALOGUE_BOXES, drawnLine, lineFrame, stackAt, type DrawnLine, type LinePart } from "./drawnLine";
import { answerHits, answerId, cycleHit, outlineRect, reachOf, remapLineSelection, storyTarget, type Reach } from "./storyElements";
import { stageTab } from "./keyboardRegions";
import { EverySceneNote, StageNote } from "./StageNote";
import type { DraggedFile } from "../assets/fileKind";
import { planFileDrop } from "./fileDrop";
import { chosenUse } from "./pictureUse";
import { focusPanel } from "./regionFocus";
import {
  CORNERS,
  boxAt,
  dragCharacter,
  dropPlacement,
  newCharacterBox,
  nudgePlacement,
  resizeCharacter,
  shownFeet,
  shownRect,
  type Corner,
  type Placement,
  type SpriteBox,
  type StageCamera,
  type StageGuide,
} from "./storyPlacement";
import type { VisualElementHit, VisualResultPayload, VisualElementInfo, VisualLayout, VisualRect } from "./types";
import { onPage, pageY } from "./pageScroll";

/** Pointer travel before a press becomes a drag. */
const DRAG_START_PX = 3;
/** Then the picture is taken for one without visible pixels (5 s). */
const PICTURE_TRIES = 25;
/** Clicks closer than this are "the same place". */
const SAME_PLACE_PX = 5;

const percent = (rect: VisualRect): CSSProperties => ({
  left: `${rect.x * 100}%`,
  top: `${rect.y * 100}%`,
  width: `${rect.w * 100}%`,
  height: `${rect.h * 100}%`,
});

type Draft =
  | { kind: "character"; id: string; character: string; start: SpriteBox; now: SpriteBox; guides: StageGuide[]; resizing: boolean }
  | { kind: "insert"; id: string; insert: string; start: VisualRect; now: VisualRect; from: { x: number; y: number }; at: { x: number; y: number } };

interface Gesture {
  pointerId: number;
  clientX: number;
  clientY: number;
  target: VisualElementHit;
  corner: Corner | null;
  moved: boolean;
  element: HTMLElement;
  /** Where the character stood when this drag took it. */
  start?: SpriteBox;
}

/** Where a thing being dragged is drawn. */
const draftBox = (draft: Draft): VisualRect => (draft.kind === "character" ? shownRect(draft.now) : draft.now);

const round = (value: number) => Math.round(value * 10000) / 10000;

function insertPosition(hit: VisualElementHit): { x: number; y: number } {
  return { x: Number(hit.values?.x ?? 0.5), y: Number(hit.values?.y ?? 0.5) };
}

/** The stage of a scene: selecting, dragging and resizing what the player
 * shows, and dropping things from the shelf. Screens use VisualEditOverlay. */
/** How long a new answer may take to appear on the stage before its typing
 * goes on in the panel. */
const ANSWER_WAIT_MS = 1500;
const LINE_FIELD_READY = '[data-testid="stage-text"][data-ready]';
const ANSWER_FIELD = '[data-testid="stage-answer-text"], [data-testid="stage-answer-field"]';

export function StoryStage({
  sceneId,
  stepIndex,
  stateAt,
  choiceShown,
  ending,
  iframeRef,
  frameUrl,
  drawnTheme,
  noteSlot,
}: {
  sceneId: string;
  stepIndex: number;
  stateAt: VisualStateAt | null;
  /** The moment ends with answers: a choice step or the scene's end choice. */
  choiceShown: boolean;
  /** Those answers are the scene's ending. */
  ending: boolean;
  iframeRef: RefObject<HTMLIFrameElement>;
  frameUrl: string;
  /** The theme the player was last given, as JSON. */
  drawnTheme: string;
  /** In the row under the preview, for the note about every scene. */
  noteSlot: HTMLElement | null;
}) {
  useI18n();
  const snapshot = useEditor((state) => state.snapshot);
  const currentStep = snapshot?.project.scenes[sceneId]?.steps[stepIndex];
  const emptyHotspots = hotspotsStepIsEmpty(currentStep);
  const selectedId = useEditor((state) => state.visualSelectedId);
  const select = useEditor((state) => state.setVisualSelectedId);
  const historyRevision = useEditor((state) => state.historyRevision);
  const trials = useEditor((state) => state.trials);
  const trialsCancelled = useEditor((state) => state.trialsCancelled);
  const mode = useStage((state) => state.mode);
  // A chip that scrubs its effect shows the effect alone (no answers on the
  // player's screen; a scene change shows the next scene): the answer labels
  // would sit over the wrong picture.
  const scrubbingChip = useStage((state) => state.effect != null && state.effect.kind !== "camera"
    && scrubModeFor(state.effect.kind, state.mode === "live" && state.effectScrub, state.sceneScrub) === "scrub");
  const shelfDrag = useStage((state) => state.shelfDrag);
  const [hits, setHits] = useState<VisualElementHit[]>([]);
  const [layout, setLayout] = useState<VisualLayout | null>(null);
  // The theme the frames belong to. After an edit of the theme they are old
  // until the player has drawn it: a drag from them would write a wrong place,
  // so the stage takes no press meanwhile, as on Screens (#qra592sy).
  const [framesOf, setFramesOf] = useState<string | null>(null);
  const theme = snapshot?.theme;
  const themeNow = useMemo(() => JSON.stringify(theme ?? null), [theme]);
  const paused = framesOf !== null && framesOf !== themeNow;
  const drawnRef = useRef(drawnTheme);
  drawnRef.current = drawnTheme;
  // A press during a pause starts nothing, also when it ends after the pause.
  const pressTaken = useRef(true);
  const longPause = useLongPause(paused);
  const takeFrames = useCallback((answer: VisualResultPayload, of: string) => {
    if (!answer.elements) return;
    setHits(answerHits(answer.elements));
    if (answer.layout) setLayout(answer.layout);
    setFramesOf(of);
  }, []);
  const [registry, setRegistry] = useState<VisualElementInfo[]>([]);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [overWords, setOverWords] = useState(false);
  /** Where the words and the name are in the dialogue box; null: not known. */
  const [line, setLine] = useState<DrawnLine | null>(null);
  const speakerOf = useStage((state) => state.speakerOf);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [ghost, setGhost] = useState<string | null>(null);
  /** Files dragged over the stage from the computer, with Shift held or not. */
  const [files, setFileDrag] = useState<{ files: DraggedFile[]; shift: boolean } | null>(null);
  const setFiles = (over: { files: DraggedFile[]; shift: boolean } | false) =>
    setFileDrag((before) => {
      if (!over) return null;
      const same = before && before.shift === over.shift && before.files.length === over.files.length
        && before.files.every((file, index) => file.name === over.files[index].name && file.type === over.files[index].type);
      return same ? before : over;
    });
  const nativeFiles = useRef<DraggedFile[]>([]);
  const [importError, setImportError] = useState<string | null>(null);
  /** Counts changes made in every scene; 0: no note. */
  const [note, setNote] = useState(0);
  const [leaving, setLeaving] = useState(false);
  /** `waits`: begun before the player that takes the stage has said what it can. */
  const [typing, setTyping] = useState<{ stepId: string; start: { x: number; y: number } | { offset: number }; serial: number; at: TypingAt; waits?: boolean } | null>(null);
  /** `fresh`: a new choice's answer, its default word selected (QA P2-8). */
  const [answerTyping, setAnswerTypingNow] = useState<{ index: number; at: TypingAt; fresh?: boolean } | null>(null);
  /** Counts the letters pressed while the dialogue box is selected, not its
   * line; 0: no hint. */
  const [boxHint, setBoxHint] = useState(0);
  const sessionNote = useStage((state) => state.note);
  const typingAt = (answer: number | null): TypingAt => ({ scene: sceneId, moment: stepIndex, ending, answer });
  const setAnswerTyping = (index: number | null, fresh = false) => {
    const before = answerTypingRef.current;
    setAnswerTypingNow(index === null ? null : { index, at: typingAt(index), fresh });
    // Typing is held until the answer's own field first has the focus (QA D8);
    // the same answer again (its field is already there) is not held anew.
    if (index === null) setAwaitingField(false);
    else if (before?.index !== index) setAwaitingField(true);
  };
  const [awaitingField, setAwaitingField] = useState(false);
  useEffect(() => {
    if (!awaitingField) return;
    const track = () => {
      // Only the new answer's own field: it can't be there before its button
      // is (an earlier answer's field may still take the focus meanwhile).
      const inField = (document.activeElement as Element | null)?.closest(ANSWER_FIELD);
      if (inField && answerOnStageRef.current) setAwaitingField(false);
    };
    document.addEventListener("focusin", track);
    return () => document.removeEventListener("focusin", track);
  }, [awaitingField]);
  const answerTypingRef = useRef(answerTyping);
  /** The answer being typed has its button on the stage (set below). */
  const answerOnStageRef = useRef(false);
  answerTypingRef.current = answerTyping;
  const answerIndex = answerTyping?.index ?? null;
  /** The holding box takes the focus once, when it comes: for a new answer
   * only, so it never takes it back from that answer's field. */
  const focusHolding = useCallback((node: HTMLTextAreaElement | null) => {
    if (!node || node === document.activeElement) return;
    node.focus({ preventScroll: true });
    // A new choice's default word is selected; otherwise typing goes on at the end.
    node.setSelectionRange(answerTypingRef.current?.fresh ? 0 : node.value.length, node.value.length);
  }, []);
  const overlay = useRef<HTMLDivElement>(null);
  const gesture = useRef<Gesture | null>(null);
  const draftRef = useRef<Draft | null>(null);
  const lastClick = useRef<{ x: number; y: number } | null>(null);
  const refreshRef = useRef<() => void>(() => undefined);
  const nudge = useRef<{ open: boolean; timer?: number }>({ open: false });

  const showDraft = (next: Draft | null) => {
    draftRef.current = next;
    setDraft(next);
    useStage.setState({
      dragged: next?.kind === "character" ? { character: next.character, place: next.now.placement } : null,
    });
  };

  useEffect(() => {
    let cancelled = false;
    void loadVisualElements(snapshot?.theme ?? null, snapshot?.screens ?? null)
      .then((list) => { if (!cancelled) setRegistry(list); })
      .catch(() => { if (!cancelled) setRegistry([]); });
    return () => { cancelled = true; };
  }, [snapshot?.theme, snapshot?.screens]);

  // One client per loaded player.
  useEffect(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !frameUrl) return;
    const client = new StageClient((message) => iframeRef.current?.contentWindow?.postMessage(message, "*"));
    let latest = 0;
    let closed = false;
    let again: number | undefined;
    const refresh = (tries = PICTURE_TRIES) => {
      window.clearTimeout(again);
      const request = ++latest;
      const of = drawnRef.current;
      void client.elements().then((answer) => {
        if (closed || request !== latest || answer?.screen !== "game" || !answer.elements) return;
        takeFrames(answer, of);
        // A picture still loading has no visible part yet. Resizing from the
        // whole picture would move the feet, so ask again.
        const loading = answer.elements.some((hit) => storyTarget(hit)?.kind === "sprite" && !hit.visible_rect);
        if (loading && tries > 0) again = window.setTimeout(() => refresh(tries - 1), 200);
      });
    };
    refreshRef.current = () => refresh();
    const ask = () => iframeRef.current?.contentWindow?.postMessage({ type: "preview_capabilities_request" }, "*");
    const retry = window.setInterval(ask, 250);
    const onMessage = (event: MessageEvent) => {
      if (event.source !== iframeRef.current?.contentWindow) return;
      const caps = parseStageCapabilities(event.data);
      if (caps) {
        window.clearInterval(retry);
        useStage.setState({ mode: stageMode(caps), choiceText: caps.choiceText >= 1, captionText: caps.captionText >= 1, effectScrub: caps.effectScrub >= 1, sceneScrub: caps.sceneScrub >= 1, stillLeadIn: caps.stillLeadIn });
        if (caps.visualQuery >= 1) refresh();
        return;
      }
      if ((event.data as { type?: string } | null)?.type === "vn-preview-ready") refresh();
      client.handle(event.data);
    };
    window.addEventListener("message", onMessage);
    useStage.setState({ client, mode: "pending", choiceText: false, captionText: false, effectScrub: false, sceneScrub: false, stillLeadIn: 0 });
    ask();
    // A player that takes the stage in the middle of a drag shows the project's
    // own places: it is told where the thing is now, or it would jump back.
    const under = draftRef.current;
    if (under?.kind === "character") void client.patch({ sprites: { [under.character]: under.now.placement } });
    else if (under?.kind === "insert") void client.patch({ inserts: { [under.insert]: under.at } });
    return () => {
      closed = true;
      window.clearTimeout(again);
      window.clearInterval(retry);
      window.removeEventListener("message", onMessage);
      client.dispose();
      if (useStage.getState().client === client) {
        useStage.setState({ client: null, mode: "pending", characters: {}, dragged: null });
      }
    };
  }, [frameUrl, iframeRef, takeFrames]);

  // The player has the theme of now: ask until it answers with its frames.
  useEffect(() => {
    if (!paused || drawnTheme !== themeNow) return;
    let stopped = false;
    void (async () => {
      while (!stopped) {
        const answer = await useStage.getState().client?.elements();
        if (stopped) return;
        if (answer?.screen === "game" && answer.elements) return takeFrames(answer, drawnTheme);
        await new Promise((resolve) => window.setTimeout(resolve, 250));
      }
    })();
    return () => { stopped = true; };
  }, [paused, drawnTheme, themeNow, frameUrl, takeFrames]);
  useEffect(() => {
    if (paused) setHoveredId(null);
  }, [paused]);

  // Choosing something on the stage closes a chip's effect.
  useEffect(() => {
    if (selectedId && useStage.getState().effect) useStage.setState({ effect: null });
  }, [selectedId]);

  // `stateAt` is set right after the player was told to show it.
  useEffect(() => {
    refreshRef.current();
    if (!stateAt) return;
    const target = selectedId ? storyTarget({ id: selectedId, source: "scene" }) : null;
    const gone =
      (target?.kind === "sprite" && !stateAt.visual.sprites[target.character]) ||
      (target?.kind === "insert" && !stateAt.visual.inserts?.[target.insert]) ||
      (target?.kind === "text" && !stateAt.line) ||
      (target?.kind === "answer" && !choiceShown);
    if (gone && !(snapshot && selectedId && putHere(selectedId, { project: snapshot.project, sceneId, stepIndex, exit: getSceneExitSelected() }))) select(null);
    // Only a new moment or state can take the selection away.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stateAt]);

  // Box ↔ caption ↔ ADV: follow the selected line to the element the player
  // reports now, so its frame stays on the words and moves with them.
  useEffect(() => {
    const next = remapLineSelection(selectedId, hits);
    if (next !== selectedId) select(next);
  }, [hits, selectedId, select]);

  // A click counts as the second one at a place only on the same moment: the
  // first click on another moment takes what is on top there (#2fyyf28c).
  useEffect(() => {
    lastClick.current = null;
  }, [sceneId, stepIndex, ending]);

  // Typing belongs to its line (or answer) on its moment: leaving either
  // closes the field, the bar and its "More" (QA F1).
  const live = mode !== "still";
  useEffect(() => {
    const now = { scene: sceneId, moment: stepIndex, ending, selectedId, live };
    if (typing && !keepsTyping(typing.at, now)) {
      setTyping(null);
      useStage.setState({ textField: null });
    }
    if (answerTyping && !keepsTyping(answerTyping.at, now)) setAnswerTypingNow(null);
  }, [sceneId, stepIndex, ending, selectedId, live, typing, answerTyping]);

  // Typing begun between two players: it opens on the stage once the new one can
  // show it, and in the panel only when that is an old template (#2fyyf28c).
  useEffect(() => {
    if (!typing?.waits || mode === "pending") return;
    if (mode === "live") {
      setTyping({ ...typing, waits: false });
      return;
    }
    const held = keepHeld(sceneId, typing.stepId);
    setTyping(null);
    const current = useEditor.getState().snapshot?.project;
    const words = (current && lineStep(current, sceneId, typing.stepId)?.text) || "";
    useStage.setState({ lineText: typing.stepId, lineTextReason: null, lineTextCaret: held ? words.length : null });
  }, [typing, mode, sceneId]);

  // Typing stopped (Escape, another moment, Play): keys held for a next line
  // have no line to go to; the keyboard is the page's again.
  useEffect(() => {
    if (!typing) typeAhead.take();
  }, [typing]);

  // A line just added from the strip: select it and type there, from its
  // start, once the stage shows a line (QA F11). The field waits for the
  // player to draw the new words.
  const typeNew = useStage((state) => state.typeNew);
  useEffect(() => {
    if (!typeNew || mode !== "live") return;
    const hit = hits.find((item) => storyTarget(item)?.kind === "text");
    if (!hit) return;
    useStage.setState({ typeNew: null });
    select(hit.id);
    setTyping({ stepId: typeNew, start: { offset: 0 }, serial: Date.now(), at: typingAt(null) });
    // `typingAt` reads this render's moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeNew, hits, mode]);

  // "Show me" in the tutorial: type the asked line or answer, the cursor after
  // its last letter, once the stage shows its moment (QA M1).
  const typeAsk = useStage((state) => state.typeAsk);
  useEffect(() => {
    const shownStep = snapshot?.project.scenes[sceneId]?.steps[stepIndex]?.id;
    const action = askAction(typeAsk, { scene: sceneId, stepId: shownStep, live: mode === "live", hits });
    if (!action) return;
    useStage.setState({ typeAsk: null });
    select(action.select);
    if ("line" in action) {
      setTyping({ stepId: action.line, start: { offset: Number.MAX_SAFE_INTEGER }, serial: Date.now(), at: typingAt(null) });
    } else {
      // The answer's field opens with the cursor after its last letter.
      setAnswerTyping(action.answer, action.fresh);
    }
    // `typingAt` reads this render's moment.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [typeAsk, hits, mode, sceneId, stepIndex, snapshot]);

  // Where the player drew the words. Asked while nothing is typed: the answer
  // to this also shows the player's own letters.
  const wordsStep = hits.some((hit) => storyTarget(hit)?.kind === "text") ? shownLineStep() : null;
  const isTyping = typing !== null;
  useEffect(() => {
    if (mode === "still" || !wordsStep) {
      setLine(null);
      return;
    }
    // Between two players the words are still where the last one drew them.
    if (isTyping || mode === "pending") return;
    let cancelled = false;
    void useStage.getState().client?.text(false).then((metrics) => {
      const box = overlay.current?.getBoundingClientRect();
      if (!cancelled && box) setLine(drawnLine(wordsStep, metrics, stageFrame({ width: box.width, height: box.height }, useEditor.getState().snapshot?.theme)));
    });
    return () => { cancelled = true; };
  }, [hits, wordsStep, mode, isTyping]);

  useEffect(() => setBoxHint(0), [selectedId, sceneId, stepIndex]);
  useEffect(() => {
    if (boxHint === 0) return;
    const timer = window.setTimeout(() => setBoxHint(0), BOX_HINT_MS);
    return () => window.clearTimeout(timer);
  }, [boxHint]);

  // The highlighted speaker goes with its line, and once words are typed.
  const lineSelected = selectedId !== null && storyTarget({ id: selectedId, source: "scene" })?.kind === "text";
  useEffect(() => {
    if (speakerOf !== null && (!lineSelected || isTyping || speakerOf !== wordsStep)) useStage.setState({ speakerOf: null });
  }, [speakerOf, lineSelected, isTyping, wordsStep]);

  // Until the field is there, the artist may begin something else: then the
  // stage gives up and never takes the focus back (#9rn8byth).
  const waiting = typeNew !== null || typeAsk !== null || typing !== null || awaitingField;
  useEffect(() => {
    if (!waiting) return;
    const giveUp = (event: Event) => {
      if (!startsElsewhere(event as globalThis.KeyboardEvent, waitPlace(event.target))) return;
      useStage.setState({ typeNew: null, typeAsk: null });
      if (awaitingField) setAnswerTyping(null);
      if (typing && !document.querySelector(LINE_FIELD_READY)) {
        keepHeld(sceneId, typing.stepId);
        setTyping(null);
      }
    };
    const events = ["pointerdown", "focusin", "keydown"];
    for (const name of events) window.addEventListener(name, giveUp, true);
    return () => { for (const name of events) window.removeEventListener(name, giveUp, true); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [waiting, typing, awaitingField, sceneId]);

  // Play: the story runs, nothing is being typed and the line isn't outlined.
  useEffect(() => {
    const onLeave = () => {
      const id = useEditor.getState().visualSelectedId;
      const kind = id ? storyTarget({ id, source: "scene" })?.kind : null;
      if (kind === "text" || kind === "answer") select(null);
      setTyping(null);
      setAnswerTypingNow(null);
      useStage.setState({ textField: null });
    };
    window.addEventListener(STAGE_LEAVE_EVENT, onLeave);
    return () => window.removeEventListener(STAGE_LEAVE_EVENT, onLeave);
  }, [select]);

  useEffect(() => {
    const characters: ReturnType<typeof useStage.getState>["characters"] = {};
    for (const hit of hits) {
      const target = storyTarget(hit);
      if (target?.kind !== "sprite" || !hit.values) continue;
      characters[target.character] = {
        box: {
          placement: { x: Number(hit.values.x), y: Number(hit.values.y), scale: Number(hit.values.scale) },
          rect: hit.rect,
          visible: hit.visible_rect ?? null,
        },
        expression: stateAt?.visual.sprites[target.character]?.expression ?? "",
      };
    }
    useStage.setState({ characters });
    // `frameUrl`: a player going away takes the places with it, and they are
    // still true while the next one has not reported its own.
  }, [hits, stateAt, frameUrl]);

  // A change of the whole game made from a scene always says so.
  const lastTheme = useRef({ theme: snapshot?.theme, revision: historyRevision, cancelled: trialsCancelled });
  /** The note there was when the colour window opened. */
  const noteBefore = useRef({ trial: trials, note: 0 });
  useEffect(() => {
    const before = lastTheme.current;
    lastTheme.current = { theme: snapshot?.theme, revision: historyRevision, cancelled: trialsCancelled };
    if (noteBefore.current.trial !== trials) noteBefore.current = { trial: trials, note };
    // Cancelled there: nothing changed after all.
    if (before.cancelled !== trialsCancelled) {
      setNote(noteBefore.current.note);
      return;
    }
    if (before.theme === snapshot?.theme) return;
    // A change in every scene brings a new note; Undo or Redo takes it away.
    setNote((count) => (before.revision === historyRevision ? count + 1 : 0));
    // `note` is read only as it was when the window opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [snapshot?.theme, historyRevision, trials, trialsCancelled]);
  const closeEverywhereNote = useCallback(() => setNote(0), []);
  const closeSessionNote = useCallback(() => useStage.setState({ note: null }), []);

  const selectable = useMemo(
    () =>
      hits.filter(
        (hit) =>
          hit.interactive !== false &&
          (!hit.child_of || storyTarget(hit)?.kind === "answer") &&
          (storyTarget(hit) || (hit.source !== "scene" && resolveHit(hit, registry))),
      ),
    [hits, registry],
  );
  const selected = selectable.find((hit) => hit.id === selectedId) ?? null;
  const hovered = selectable.find((hit) => hit.id === hoveredId) ?? null;
  // As on Screens: the quick menu is taken hold of at once, also while the
  // dialogue box it stands in is selected.
  const quickHit = !selected || selected.id === "game.dialogue.box"
    ? selectable.find((hit) => hit.id === "game.quick.inline") ?? null
    : null;
  const quickInfo = quickHit && resolveHit(quickHit, registry)?.element;
  const selectedInfo = selected && !storyTarget(selected) ? resolveHit(selected, registry)?.element ?? null : null;
  useSelectedPlace(selectedInfo ? selectedInfo.move_fields.map((field) => field.path) : null, selected ? selected.place_rect ?? selected.rect : null, layout);

  const camera: StageCamera = useMemo(() => {
    const zoom = Number(hits.find((hit) => hit.id === "game.camera")?.values?.zoom ?? 1);
    return { zoom, background: hits.find((hit) => hit.id === "game.background")?.rect ?? null };
  }, [hits]);

  const name = useCallback((hit: VisualElementHit): string => {
    const target = storyTarget(hit);
    if (target?.kind === "sprite") return characterName(snapshot?.project ?? {}, target.character);
    if (target?.kind === "background") return t("stage.background");
    if (target?.kind === "insert") {
      const asset = stateAt?.visual.inserts?.[target.insert]?.asset;
      return (asset && assetDisplayName(asset)) || t("stage.insert");
    }
    if (target?.kind === "text") return t("stage.line");
    if (target?.kind === "answer") return t("stage.answer", { n: target.index + 1 });
    const info = resolveHit(hit, registry)?.element;
    return info ? visualElementLabel(info) : hit.id;
  }, [snapshot?.project, stateAt, registry]);
  const labelOf = (hit: VisualElementHit) =>
    reachOf(hit) === "all" ? t("stage.everyScene", { name: name(hit) }) : name(hit);

  function clear() {
    select(null);
    setHoveredId(null);
    lastClick.current = null;
    // Tab now leaves the stage instead of walking through it again.
    setLeaving(true);
    overlay.current?.focus({ preventScroll: true });
  }

  const size = () => {
    const box = overlay.current?.getBoundingClientRect();
    return { w: box?.width ?? 1, h: box?.height ?? 1 };
  };
  const pointOf = (event: { clientX: number; clientY: number }) =>
    overlay.current
      ? clientToNormalized(event.clientX, event.clientY, overlay.current.getBoundingClientRect())
      : null;

  // ---- pointer -------------------------------------------------------------

  function onPointerDown(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || (event.target as HTMLElement).closest(`button, .visual-drag-root, ${OWN_CONTROLS}`)) return;
    event.preventDefault();
    const point = pointOf(event);
    // On the line being typed but beside its letters: typing goes on there.
    const field = typing && useStage.getState().textField;
    if (field && point && stackAt(selectable, line, point.x, point.y).part === "words") {
      field.api.point(event.clientX, event.clientY);
      return;
    }
    overlay.current?.focus({ preventScroll: true });
    // Between two players a drag may begin too: the one that comes is told where
    // the thing is, as in the middle of a drag (#2fyyf28c).
    if (!point || mode === "still" || paused) return;
    const corner = (event.target as HTMLElement).dataset.corner as Corner | undefined;
    // A thing just let go lies where it was left, whatever its last frame says.
    const left = draftRef.current;
    const { stack: under } = stackAt(
      left ? selectable.map((hit) => (hit.id === left.id ? { ...hit, rect: draftBox(left), visible_rect: undefined } : hit)) : selectable,
      line, point.x, point.y,
    );
    const stack = under.map((hit) => selectable.find((item) => item.id === hit.id) ?? hit);
    // What is selected moves even when something lies over it.
    const target = (corner || stack.some((hit) => hit.id === selectedId)) && selected ? selected : stack[0];
    const kind = target && storyTarget(target)?.kind;
    if (!target || (kind !== "sprite" && kind !== "insert")) return;
    gesture.current = {
      pointerId: event.pointerId,
      clientX: event.clientX,
      clientY: pageY(event),
      target,
      corner: corner ?? null,
      moved: false,
      element: event.currentTarget,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  }

  function onPointerMove(event: ReactPointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current) {
      // Over the editor's own controls (the format bar, a tag, a menu)
      // nothing on the stage under them is pointed at.
      if ((event.target as HTMLElement).closest(OWN_CONTROLS)) {
        setHoveredId(null);
        return;
      }
      const point = paused ? null : pointOf(event);
      const under = point ? stackAt(selectable, line, point.x, point.y) : null;
      setHoveredId((under && (onNamed(under.part) ? cycleHit(under.stack, selectedId, true) : under.stack[0]))?.id ?? null);
      setOverWords(under?.part === "words");
      return;
    }
    const dx = event.clientX - current.clientX;
    const dy = pageY(event) - current.clientY;
    if (!current.moved) {
      if (Math.hypot(dx, dy) < DRAG_START_PX) return;
      current.moved = true;
      setHoveredId(null);
      select(current.target.id);
    }
    const stage = size();
    const delta = { x: dx / stage.w, y: dy / stage.h };
    const target = storyTarget(current.target);
    const client = useStage.getState().client;
    if (target?.kind === "sprite") {
      if (!current.start) loadGhost(target.character);
      const start = current.start ??= currentCharacter(target.character)?.box;
      if (!start) return;
      const settings = { stage, off: event.altKey };
      const moved = current.corner
        ? resizeCharacter(start, current.corner, delta, { ...settings, otherScales: otherScales(target.character) })
        : dragCharacter(start, delta, settings);
      showDraft({
        kind: "character",
        id: current.target.id,
        character: target.character,
        start,
        now: boxAt(start, moved.placement),
        guides: "guides" in moved ? moved.guides : [],
        resizing: current.corner !== null,
      });
      void client?.patch({ sprites: { [target.character]: moved.placement } });
    } else if (target?.kind === "insert") {
      // From where the project has it: the frame can be of a drag before.
      const known = insertPosition(current.target);
      const from = stateInsert(target.insert) ?? known;
      const at = { x: insertLimit(from.x + delta.x), y: insertLimit(from.y + delta.y) };
      const rect = { ...current.target.rect, x: current.target.rect.x + from.x - known.x, y: current.target.rect.y + from.y - known.y };
      showDraft({
        kind: "insert",
        id: current.target.id,
        insert: target.insert,
        start: rect,
        now: { ...rect, x: rect.x + at.x - from.x, y: rect.y + at.y - from.y },
        from,
        at,
      });
      void client?.patch({ inserts: { [target.insert]: at } });
    }
  }

  function onPointerUp(event: ReactPointerEvent<HTMLDivElement>) {
    const current = gesture.current;
    if (!current || current.pointerId !== event.pointerId) return;
    gesture.current = null;
    const done = draftRef.current;
    if (!current.moved) {
      // The press stopped the drag before it from settling.
      if (done) void settle(undefined);
      return;
    }
    swallowNextClick();
    if (done?.kind === "character") void settle(moveCharacter(done.character, done.now.placement));
    else if (done?.kind === "insert") void settle(moveInsert(done.insert, done.at));
  }

  /** Keep the draft on screen until the player reports the new places. */
  async function settle(drawn: Promise<unknown> | undefined) {
    await drawn;
    const of = drawnRef.current;
    const answer = await useStage.getState().client?.elements();
    if (gesture.current) return;
    if (answer?.elements) takeFrames(answer, of);
    showDraft(null);
  }

  function cancelGesture() {
    const current = gesture.current;
    if (!current) return;
    gesture.current = null;
    if (current.element.hasPointerCapture(current.pointerId)) current.element.releasePointerCapture(current.pointerId);
    swallowNextClick({ waitForPointerUp: true });
    const old = draftRef.current;
    const client = useStage.getState().client;
    if (old?.kind === "character") void settle(client?.patch({ sprites: { [old.character]: old.start.placement } }));
    if (old?.kind === "insert") void settle(client?.patch({ inserts: { [old.insert]: old.from } }));
  }

  useEffect(() => {
    // Capture: a drag is cancelled before anything else hears about Esc.
    const onEscape = (event: globalThis.KeyboardEvent) => {
      if (event.key !== "Escape" || !gesture.current) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancelGesture();
    };
    window.addEventListener("keydown", onEscape, true);
    return () => window.removeEventListener("keydown", onEscape, true);
  });

  /** The name of the line it has selected is under the pointer: a click
   * anywhere on it goes on to the plate. */
  const onNamed = (part: LinePart | null) =>
    part === "name" && selected !== null && storyTarget(selected)?.kind === "text" && speakerOf !== null && speakerOf === shownLineStep();

  function onClick(event: React.MouseEvent<HTMLDivElement>) {
    if (!pressTaken.current || (event.target as HTMLElement).closest(`button, ${OWN_CONTROLS}`)) return;
    const point = pointOf(event);
    if (!point) return;
    const stage = size();
    const last = lastClick.current;
    const same = last !== null && Math.hypot((point.x - last.x) * stage.w, (point.y - last.y) * stage.h) <= SAME_PLACE_PX;
    lastClick.current = point;
    const { stack, part } = stackAt(selectable, line, point.x, point.y);
    // While typing, the line's own clicks place the cursor (Esc first to reach
    // what lies under it).
    if (typing && part === "words") return;
    const next = cycleHit(stack, selectedId, same || onNamed(part));
    select(next?.id ?? null);
    // A click on the words puts the cursor there; on an answer, types it.
    const kind = next && storyTarget(next);
    // On the name: who says the line shows in the panel. No key goes there,
    // or a stray letter would change the speaker.
    const named = kind?.kind === "text" && part === "name" ? shownLineStep() : null;
    useStage.setState({ speakerOf: named });
    if (named) {
      // The frame of what one more click here takes: the name's plate.
      setHoveredId(cycleHit(stack, next!.id, true)?.id ?? null);
      return;
    }
    if (kind?.kind === "text" && !same) editLine({ x: event.clientX, y: event.clientY });
    else if (kind?.kind === "answer" && !same) typeAnswer(kind.index);
  }

  /** Type an answer on its button; a button of another choice sends the
   * typing to the panel, where the selected choice is edited. */
  function typeAnswer(index: number) {
    if (foreignAnswers && !answerButtons.some((button) => button.index === index)) answerToPanel(index);
    else setAnswerTyping(index);
  }

  function answerToPanel(index: number) {
    setAnswerTyping(null);
    useStage.setState({ note: { text: t("stage.answerInPanel") } });
    // The answer's field in the panel takes the focus, the caret at its end,
    // so the next key goes on with the word.
    let tries = 0;
    const focus = () => {
      const input = document.querySelector<HTMLInputElement>(`[data-testid="stage-answer-input-${index}"]`);
      if (input) {
        input.focus({ preventScroll: false });
        input.setSelectionRange(input.value.length, input.value.length);
      } else if (++tries < 20) window.requestAnimationFrame(focus);
    };
    window.requestAnimationFrame(focus);
  }

  /** The step whose line is on the stage. */
  function shownLineStep(): string | null {
    const hit = hits.find((item) => storyTarget(item)?.kind === "text");
    if (hit?.step_id) return hit.step_id;
    const all = useEditor.getState().snapshot?.project.scenes[sceneId]?.steps ?? [];
    for (let index = Math.min(stepIndex, all.length - 1); index >= 0; index -= 1) {
      if (all[index].type === "line") return all[index].id;
    }
    return null;
  }

  function editLine(start: { x: number; y: number } | { offset: number } = { offset: Number.MAX_SAFE_INTEGER }) {
    const stepId = shownLineStep();
    // A line already open as text in the panel is typed there, not on the stage.
    if (stepId && useStage.getState().lineText === stepId) {
      document.querySelector<HTMLTextAreaElement>("[data-testid=stage-line-text]")?.focus();
      return;
    }
    if (mode !== "still" && stepId) {
      const waits = mode === "pending";
      setTyping({ stepId, start, serial: Date.now(), at: typingAt(null), waits });
      // Letters typed meanwhile are kept for the field.
      if (waits) typeAhead.start([], t("stage.typeLine"));
    } else if (stepId) useStage.setState({ lineText: stepId, lineTextReason: null, lineTextCaret: null });
  }

  function lineFallback(reason: LineFallback, afterHeld = false) {
    const stepId = typing?.stepId ?? shownLineStep();
    // Typed past what the stage can show: the panel goes on where the caret was.
    const letters = typing ? useStage.getState().textField?.api.caret() : undefined;
    const current = useEditor.getState().snapshot?.project;
    const source = (current && stepId && lineStep(current, sceneId, stepId)?.text) || "";
    setTyping(null);
    // The panel's own text box, in full view (QA F5).
    useStage.setState({ note: { text: t(`stage.fallback.${reason}`) }, lineText: stepId, lineTextReason: reason, lineTextCaret: afterHeld ? source.length : panelCaret(source, letters), textField: null });
  }

  function stopTyping() {
    setTyping(null);
    useStage.setState({ textField: null });
    overlay.current?.focus({ preventScroll: true });
  }

  function loadGhost(character: string) {
    setGhost(null);
    const asset = stateAt?.visual.sprites[character]?.asset;
    if (asset && !asset.endsWith(".anim.json")) void previewFor(asset).then(setGhost);
  }

  const otherScales = (character: string) =>
    Object.entries(useStage.getState().characters)
      .filter(([id]) => id !== character)
      .map(([, other]) => other.box.placement.scale);

  // ---- keyboard ------------------------------------------------------------

  function closeNudge() {
    window.clearTimeout(nudge.current.timer);
    if (!nudge.current.open) return;
    nudge.current.open = false;
    useEditor.getState().endHistoryGroup();
    refreshRef.current();
  }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(() => closeNudge, []);

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    if ((event.target as HTMLElement).closest(".stage-note, .stage-text, .stage-answer-holding")) return;
    if (event.key === "Escape") {
      if (!selected && !hovered) return;
      event.preventDefault();
      event.stopPropagation();
      clear();
      return;
    }
    if (event.key === "Tab" && selected) {
      const next = stageTab(selectable.map((hit) => hit.id), selected.id, event.shiftKey);
      if (next === "panel") {
        // After the last thing: its settings in the panel. The selection stays.
        if (focusPanel()) event.preventDefault();
        return;
      }
      event.preventDefault();
      if (next) overlay.current?.querySelector<HTMLElement>(`[data-stage-item="${CSS.escape(next.item)}"]`)?.focus({ preventScroll: true });
      return;
    }
    const kind = selected && storyTarget(selected);
    // The name was clicked, or the thing is the same in every scene: keys
    // pressed by habit change nothing and open nothing. Tab goes to the panel.
    const boxText = selected && DIALOGUE_BOXES.has(selected.id) ? hits.find((hit) => storyTarget(hit)?.kind === "text") : undefined;
    if (boxText && !event.ctrlKey && !event.metaKey && !event.altKey) {
      if (event.key === "Enter") {
        event.preventDefault();
        setBoxHint(0);
        select(boxText.id);
        editLine();
        return;
      }
      if (event.key.length === 1 || event.key === "Backspace" || event.key === "Delete") {
        event.preventDefault();
        setBoxHint((count) => count + 1);
        return;
      }
    }
    const quiet = selected && (reachOf(selected) === "all" || (kind?.kind === "text" && speakerOf !== null && speakerOf === shownLineStep()));
    if (quiet && ["Enter", "Delete", "Backspace"].includes(event.key)) {
      event.preventDefault();
      return;
    }
    if ((event.key === "Delete" || event.key === "Backspace") && kind && (kind.kind === "text" || kind.kind === "answer")) {
      event.preventDefault();
      removeSelected(kind);
      return;
    }
    if (event.key === "Enter" && selected) {
      event.preventDefault();
      if (kind?.kind === "text") {
        editLine();
      } else if (kind?.kind === "answer") {
        typeAnswer(kind.index);
      } else document.querySelector<HTMLElement>("[data-testid=stage-inspector] :is(input, button:not([data-testid=stage-back]))")?.focus();
      return;
    }
    const target = selected && storyTarget(selected);
    if (!event.key.startsWith("Arrow") || !target || !layout || mode === "still") return;
    if (target.kind !== "sprite" && target.kind !== "insert") return;
    event.preventDefault();
    event.stopPropagation();
    const base = { w: layout.base_width, h: layout.base_height };
    if (!nudge.current.open) {
      nudge.current.open = true;
      useEditor.getState().beginHistoryGroup();
    }
    window.clearTimeout(nudge.current.timer);
    nudge.current.timer = window.setTimeout(closeNudge, 600);
    if (target.kind === "sprite") {
      const box = currentCharacter(target.character)?.box;
      const place = box && nudgePlacement(box.placement, event.key, event.shiftKey, base);
      if (place) void moveCharacter(target.character, place).then(() => refreshRef.current());
    } else {
      const now = stateInsert(target.insert) ?? insertPosition(selected);
      const moved = nudgePlacement({ ...now, scale: 1 }, event.key, event.shiftKey, base);
      if (moved) {
        void moveInsert(target.insert, { x: insertLimit(moved.x), y: insertLimit(moved.y) }).then(() => refreshRef.current());
      }
    }
  }

  function removeSelected(kind: { kind: "text" } | { kind: "answer"; index: number }) {
    const store = useEditor.getState();
    const project = store.snapshot?.project;
    if (!project) return;
    if (kind.kind === "text") {
      const stepId = shownLineStep();
      if (!stepId) return;
      store.mutateProject((current) => removeStep(current, sceneId, stepId));
      undoNote(t("stage.lineRemoved"));
    } else {
      const home = homeOnStage(project, sceneId, stepIndex, selected ?? undefined, getSceneExitSelected());
      if (!home) return;
      // A button of another choice is not one of these answers (QA D8).
      if (!answerButtons.some((button) => button.index === kind.index)) return;
      const next = removeAnswer(project, home, kind.index);
      if (next === project) {
        useStage.setState({ note: { text: t("stage.lastAnswer") } });
        return;
      }
      store.mutateProject((current) => removeAnswer(current, home, kind.index));
      answerRemovedNote(answers(project, home)[kind.index]?.text ?? "", kind.index);
    }
    select(null);
  }

  function stateInsert(insert: string): { x: number; y: number } | null {
    const all = useEditor.getState().snapshot?.project.scenes[sceneId]?.steps ?? [];
    for (let index = Math.min(stepIndex, all.length - 1); index >= 0; index -= 1) {
      const step = all[index];
      if (step.type === "insert_show" && step.insert === insert) return step.position;
    }
    return null;
  }

  // ---- dropping ------------------------------------------------------------

  const stageAspect = layout ? layout.viewport.w / layout.viewport.h : 16 / 9;
  const dragPoint = shelfDrag ? pointOf({ clientX: shelfDrag.x, clientY: shelfDrag.y }) : null;
  const inside = dragPoint !== null && onPage(shelfDrag!.y) && dragPoint.x >= 0 && dragPoint.x <= 1 && dragPoint.y >= 0 && dragPoint.y <= 1;
  const dropAt = shelfDrag && dragPoint && inside
    ? dropPlacement(dragPoint, camera, { stage: size(), off: shelfDrag.alt })
    : null;
  useEffect(() => {
    useStage.setState({ dropPlace: dropAt });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [dropAt?.x, dropAt === null]);

  const hasFiles = (event: DragEvent) => Array.from(event.dataTransfer.types).includes("Files");
  // While dragging, a browser shows each file's type but not its name.
  const draggedFiles = (event: DragEvent): DraggedFile[] =>
    Array.from(event.dataTransfer.items).filter((item) => item.kind === "file").map((item) => ({ type: item.type }));
  function onFiles(event: DragEvent<HTMLDivElement>) {
    if (!hasFiles(event)) return;
    event.preventDefault();
    event.stopPropagation();
    const { clientX, clientY, shiftKey: shift, altKey: alt } = event;
    dropFiles(Array.from(event.dataTransfer.files), { clientX, clientY }, { shift, alt });
  }
  /** Let go at `at`: a character stands there, as a tile from the shelf would. */
  function dropFiles(dropped: Array<File | string>, at: { clientX: number; clientY: number }, keys: { shift: boolean; alt: boolean }) {
    setFiles(false);
    setImportError(null);
    const point = pointOf(at);
    const place = point && dropPlacement(point, cameraRef.current, { stage: size(), off: keys.alt });
    void importOntoStage(dropped, place, keys.shift).catch((cause) => setImportError(errorMessage(cause)));
  }
  // The desktop app's drag is listened to once: it reads the camera of now here.
  const cameraRef = useRef(camera);
  cameraRef.current = camera;
  // The desktop app's drag carries no keys: listen for Shift and Alt while files are over the stage.
  const shiftHeld = useRef(false);
  const altHeld = useRef(false);
  useEffect(() => {
    const key = (event: globalThis.KeyboardEvent) => {
      if (event.key === "Alt") altHeld.current = event.type === "keydown";
      if (event.key !== "Shift") return;
      shiftHeld.current = event.type === "keydown";
      setFileDrag((before) => (before ? { ...before, shift: shiftHeld.current } : before));
    };
    window.addEventListener("keydown", key);
    window.addEventListener("keyup", key);
    return () => {
      window.removeEventListener("keydown", key);
      window.removeEventListener("keyup", key);
    };
  }, []);
  const api = useEditor((state) => state.api);
  useEffect(() => api.onFileDrag?.((event) => {
    const point = event.type === "leave" ? null : pointOf({ clientX: event.x, clientY: event.y });
    const over = point !== null && event.type !== "leave" && onPage(event.y) && point.x >= 0 && point.x <= 1 && point.y >= 0 && point.y <= 1;
    if (event.type === "over" && event.paths) nativeFiles.current = event.paths.map((name) => ({ name }));
    if (event.type !== "drop") setFiles(over && { files: nativeFiles.current, shift: shiftHeld.current });
    else if (over) dropFiles(event.paths, { clientX: event.x, clientY: event.y }, { shift: shiftHeld.current, alt: altHeld.current });
    else setFiles(false);
    // `dropFiles` and what it calls only touch refs, setters and the store.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }), [api]);

  let dropLabel: string | null = null;
  const filePlan = files ? planFileDrop(files.files) : null;
  // A picture from the shelf: what it becomes, by its look and Shift.
  const pictureUse = shelfDrag?.item.kind === "picture" ? chosenUse(shelfDrag.guess ?? "background", shelfDrag.shift) : null;
  if (filePlan) {
    dropLabel =
      filePlan.kind === "import" ? tp("stage.drop.importFiles", filePlan.count) + (filePlan.pictures ? t("stage.drop.importCharacters") : "")
      : filePlan.kind === "picture" ? t("stage.drop.filePicture")
      : filePlan.kind === "sound" ? (filePlan.name ? t("stage.drop.sound", { name: filePlan.name }) : t("stage.drop.fileSound"))
      : t("stage.drop.fileNone");
  } else if (dropAt && shelfDrag) {
    const { item } = shelfDrag;
    if (item.kind === "character") {
      const who = characterName(snapshot?.project ?? {}, item.character);
      dropLabel = t(stateAt?.visual.sprites[item.character] ? "stage.drop.characterHere" : "stage.drop.character", { name: who });
    } else if (item.kind === "picture") {
      dropLabel = pictureUse === "character"
        ? t("stage.drop.pictureCharacter", { name: assetDisplayName(item.asset) })
        : t("stage.drop.pictureBackground");
    } else dropLabel = t(`stage.drop.${item.kind}` as const, { name: assetDisplayName(item.asset) });
  }
  const dropBox = dropAt && shelfDrag && (shelfDrag.item.kind === "character" || pictureUse === "character")
    ? newCharacterBox(dropAt, shelfDrag.aspect, stageAspect, camera)
    : null;
  const dropFill = filePlan?.kind === "picture" || filePlan?.kind === "import"
    || shelfDrag?.item.kind === "background" || pictureUse === "background";
  useEffect(() => useStage.setState({ stageAspect }), [stageAspect]);

  // ---- ghost dialogue box ----------------------------------------------------

  // A moment with no line shows where its line would be; a click adds one
  // there and types in it (QA P2-9).
  const ghostScene = snapshot?.project.scenes[sceneId];
  const ghostAt = ghostScene && !choiceShown ? ghostLineAt(ghostScene.steps, ghostScene.exit, stepIndex) : null;
  const ghostTheme = snapshot?.theme;
  // The player names the box only while a line is shown (visual_query.rs,
  // `is_line`), so the ghost is placed by `ghostLineRect`, a copy of the
  // player's DialogueGeometry/AdvGeometry (checked against native pixels in
  // #bv6e5jhp).
  // A moment that does not wait shows what comes next (a jump not taken, then
  // a line): when the player says a line or answers are on the stage, the
  // ghost would cover them.
  const somethingShown = hits.some((hit) => hit.id === "game.dialogue.box" || hit.id === "game.dialogue.adv.gradient" || hit.id === "game.dialogue.caption" || hit.id === "game.choices");
  const themeBox = useMemo(() => (ghostAt === null ? null : ghostLineRect(themeForEditing(ghostTheme ?? null), layout)), [ghostAt, ghostTheme, layout]);
  const ghostRect = ghostAt === null || somethingShown ? null : themeBox;
  const ghostShown = ghostRect !== null && mode === "live" && !typing && !draft && !dropLabel && !dropBox && !scrubbingChip;
  function addGhostLine() {
    if (ghostAt === null) return;
    const editor = useEditor.getState();
    editor.insertStep(sceneId, ghostAt, "line");
    const added = useEditor.getState().snapshot?.project.scenes[sceneId]?.steps[ghostAt];
    if (added?.type !== "line") return;
    setSceneExitSelected(false);
    setSceneStepIndex(ghostAt);
    useStage.setState({ typeNew: added.id });
  }

  // ---- answers -------------------------------------------------------------

  const [exitSelected] = useSceneExitSelected();
  const drawnAnswers = useMemo(
    () =>
      hits.flatMap((hit) => {
        const target = storyTarget(hit);
        // Read once per set of hits, not per keystroke: the buttons stay the
        // same object while an answer is typed (as before QA D8).
        const project = useEditor.getState().snapshot?.project;
        if (target?.kind !== "answer" || !project) return [];
        const home = hit.field ? choiceHome(project, hit.scene_id ?? sceneId, hit.step_id, hit.field) : null;
        return [{ index: target.index, place: hit.answer_place ?? target.index, rect: hit.rect, hidden: hit.condition_hides === true, hit, home }];
      }),
    [hits, sceneId],
  );
  const answerHome = snapshot ? homeOnStage(snapshot.project, sceneId, stepIndex, drawnAnswers[0]?.hit, exitSelected) : null;
  const homeKey = answerHome ? choiceKey(answerHome) : null;
  // Only the buttons of the choice being edited take typing (QA D8).
  const { mine: answerButtons, foreign: foreignAnswers } = useMemo(
    () => buttonsOf(answerHome, drawnAnswers),
    // `homeKey` stands for `answerHome`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [homeKey, drawnAnswers],
  );
  // A new answer is on the stage once the player has drawn it: ask again.
  useEffect(() => {
    if (answerIndex === null || answerButtons.some((button) => button.index === answerIndex)) return;
    const timer = window.setTimeout(() => refreshRef.current(), 150);
    return () => window.clearTimeout(timer);
  }, [answerIndex, answerButtons]);
  // Until then the typing is held and written into the answer; if its button
  // never comes, the answer goes on in the panel. Typed letters are never lost.
  const answerMissing = answerIndex !== null && !answerButtons.some((button) => button.index === answerIndex);
  answerOnStageRef.current = answerIndex !== null && !answerMissing;
  const holding = awaitingField && answerIndex !== null && answerHome !== null && mode !== "still";
  useEffect(() => {
    if (!holding || !answerMissing || answerIndex === null) return;
    const timer = window.setTimeout(() => answerToPanel(answerIndex), ANSWER_WAIT_MS);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [holding, answerMissing, answerIndex]);

  // ---- drawing -------------------------------------------------------------

  const draftRect = draft ? draftBox(draft) : null;
  const frameOf = (hit: VisualElementHit) => lineFrame(hit, line) ?? outlineRect(hit);
  const outline = (hit: VisualElementHit, kind: "hover" | "selected") => {
    const rect = kind === "selected" && draft?.id === hit.id && draftRect ? draftRect : frameOf(hit);
    const reach: Reach = reachOf(hit);
    // A line's name plate sits at its left end: the tag goes to the right one.
    const end = storyTarget(hit)?.kind === "text";
    return (
      <div className={`stage-outline ${kind} reach-${reach}`} style={percent(rect)} data-testid={`stage-${kind}`} data-stage-id={hit.id} key={kind}>
        <StageTag text={labelOf(hit)} end={end} answer={hit.id.startsWith("game.choice")} row={answersInRow(answerButtons.map((button) => button.rect))} />
        {kind === "selected" && mode === "live" && (!paused || draft) && storyTarget(hit)?.kind === "sprite" &&
          CORNERS.map((corner) => (
            <i key={corner} className={`stage-corner ${corner}`} data-corner={corner} data-testid={`stage-corner-${corner}`} />
          ))}
      </div>
    );
  };
  const place = draft?.kind === "character" ? draft.now.placement : null;
  const feet = draft?.kind === "character" ? shownFeet(draft.now) : null;

  return (
    <div
      ref={overlay}
      className={`stage-overlay${draft ? " dragging" : ""}${paused ? " paused" : ""}${overWords && hovered ? " over-words" : ""}`}
      role="group"
      tabIndex={0}
      aria-label={t("stage.label")}
      aria-description={t("stage.keys")}
      data-testid="story-stage"
      data-stage-mode={mode}
      data-stage-frames={paused ? "waiting" : "ready"}
      data-stage-items={selectable.length}
      data-line={line?.step}
      data-pictures={(mode === "live" && hits.length === 0) || hits.some((hit) => storyTarget(hit)?.kind === "sprite" && !hit.visible_rect) ? "loading" : "ready"}
      onPointerDownCapture={() => { pressTaken.current = !paused; }}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerUp}
      onPointerCancel={cancelGesture}
      onPointerLeave={() => setHoveredId(null)}
      onClick={onClick}
      onKeyDown={onKeyDown}
      onKeyUp={(event) => { if (event.key.startsWith("Arrow")) closeNudge(); }}
      onBlur={(event) => { if (!event.currentTarget.contains(event.relatedTarget)) setLeaving(false); }}
      onDragOver={(event) => { if (hasFiles(event)) { event.preventDefault(); setFiles({ files: draggedFiles(event), shift: event.shiftKey }); } }}
      onDragLeave={() => setFiles(false)}
      onDrop={onFiles}
    >
      {selectable.map((hit) => (
        <button
          key={hit.id}
          type="button"
          className="stage-item"
          style={percent(frameOf(hit))}
          tabIndex={leaving ? -1 : 0}
          aria-pressed={hit.id === selectedId}
          data-stage-item={hit.id}
          onFocus={() => select(hit.id)}
          onClick={() => select(hit.id)}
        >
          {labelOf(hit)}
        </button>
      ))}
      {draft?.kind === "character" && !draft.resizing && ghost && (
        <img className="stage-ghost" src={ghost} alt="" style={percent(draft.start.rect)} data-testid="stage-ghost" />
      )}
      {draft && (
        <div className="stage-before" style={percent(draft.kind === "character" ? shownRect(draft.start) : draft.start)} />
      )}
      {draft?.kind === "character" && draft.guides.map((guide, index) => (
        <div
          key={index}
          className={`stage-guide ${guide.axis}${guide.snapped ? " snapped" : ""}`}
          style={guide.axis === "x" ? { left: `${guide.position * 100}%` } : { top: `${guide.position * 100}%` }}
          data-testid={guide.snapped ? `stage-snapped-${guide.axis}` : undefined}
        >
          <span>{t(guide.axis === "y" ? "stage.guide.height" : (["stage.guide.left", "stage.guide.centre", "stage.guide.right"] as const)[index])}</span>
        </div>
      ))}
      {/* While words are typed, a pointer left on a character frames nothing over them. */}
      {boxHint > 0 && selected && DIALOGUE_BOXES.has(selected.id) && (
        <p className="stage-box-hint" role="status" data-testid="stage-box-hint" style={{ bottom: `${Math.min(0.8, 1 - selected.rect.y) * 100}%` }}>{t("stage.boxSelected")}</p>
      )}
      {hovered && hovered.id !== selected?.id && !draft && !typing && answerTyping === null && outline(hovered, "hover")}
      {selected && outline(selected, "selected")}
      {draft?.kind === "character" && draft.resizing && draftRect && feet && (
        <>
          <div className="stage-feet" style={{ left: `${draftRect.x * 100}%`, width: `${draftRect.w * 100}%`, top: `${Math.min(0.995, feet.y) * 100}%` }} data-testid="stage-feet" />
          {/* At the stage's left edge, on the line's height: never over the corners. */}
          <span className="stage-feet-label" style={{ top: `${Math.min(0.995, feet.y) * 100}%` }} data-testid="stage-feet-label">{t("stage.guide.feet")}</span>
        </>
      )}
      {place && feet && draft?.kind === "character" && (
        <span className="stage-readout" style={{ left: `${Math.min(0.9, Math.max(0.1, feet.x)) * 100}%`, top: `${Math.min(0.94, feet.y) * 100}%` }} data-testid="stage-readout">
          {draft.resizing ? `${Math.round(place.scale * 100)}%` : `↔ ${Math.round(place.x * 100)}%  ↕ ${Math.round(place.y * 100)}%`}
        </span>
      )}
      {longPause && (
        <div className="visual-note" role="status" data-testid="stage-updating">{t("visual.updating")}</div>
      )}
      {/* Under the quick menu, which stands in the same box. */}
      {mode === "live" && !paused && !typing && !scrubbingChip && !draft && (
        <StageQuestion sceneId={sceneId} hit={hits.find((hit) => hit.id === "game.question")} />
      )}
      {selected && selectedInfo && (
        <DragHandles
          active
          paused={paused}
          clickThrough
          element={selectedInfo}
          hit={selected}
          layout={layout}
          others={selectable.filter((hit) => hit.id !== selected.id && hit.source !== "scene").map((hit) => hit.rect)}
          iframeRef={iframeRef}
        />
      )}
      {quickHit && quickInfo && mode === "live" && !typing && (
        <DragHandles
          active
          paused={paused}
          grabOnly
          element={quickInfo}
          hit={quickHit}
          layout={layout}
          others={selectable.filter((hit) => hit.id !== quickHit.id && !hit.id.startsWith("game.quick.button.") && hit.source !== "scene").map((hit) => hit.rect)}
          iframeRef={iframeRef}
          onCommit={() => select(quickHit.id)}
        />
      )}
      {!dropLabel && !dropBox && emptyHotspots && mode === "live" && (
        <p className="stage-empty-hint" data-testid="stage-hotspots-hint">{t("stage.emptyHotspotsHint")}</p>
      )}
      {!dropLabel && !dropBox && !emptyHotspots && stateAt && !stateAt.visual.background && mode === "live" && (
        // An empty stage says what to do first (QA minor); gone once there is a background.
        answerButtons.length > 0
          ? <ChoiceHint text={t("stage.emptyHint")} />
          : <p className="stage-empty-hint" data-testid="stage-empty-hint">{t("stage.emptyHint")}</p>
      )}
      {dropLabel && (
        <div className={`stage-drop${dropFill ? " fill" : ""}`} data-testid="stage-drop" data-files={filePlan?.kind}>
          <span>{dropLabel}</span>
        </div>
      )}
      {dropBox && (shelfDrag?.image
        ? <img className="stage-ghost drop" src={shelfDrag.image} alt="" style={percent(dropBox.rect)} data-testid="stage-drop-character" />
        : <div className="stage-before" style={percent(dropBox.rect)} data-testid="stage-drop-character" />)}
      {ghostShown && ghostRect && (
        <button
          type="button"
          className="stage-ghost-line"
          data-testid="stage-ghost-line"
          style={percent(ghostRect)}
          onPointerDown={(event) => event.stopPropagation()}
          // Enter or Space on the focused box does what a click does; the
          // stage's own keys stay out of it.
          onKeyDown={(event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            event.preventDefault();
            event.stopPropagation();
            addGhostLine();
          }}
          onClick={(event) => { event.stopPropagation(); addGhostLine(); }}
        >
          <span>{t("stage.ghostLine")}</span>
        </button>
      )}
      {mode === "still" && <p className="stage-old" data-testid="stage-old-template">{t("stage.oldTemplate")}</p>}
      {importError && <p className="stage-old stage-old-bad" role="alert" data-testid="stage-import-error">{importError}</p>}
      {typing && !typing.waits && (
        <StageTyping
          key={`${typing.stepId}-${typing.serial}`}
          sceneId={sceneId}
          stepId={typing.stepId}
          start={typing.start}
          frame={stageFrame({ width: size().w, height: size().h }, snapshot?.theme)}
          box={hits.find((hit) => hit.id === "game.dialogue.box" || hit.id === "game.dialogue.adv.gradient")?.rect ?? null}
          onClose={stopTyping}
          onFallback={lineFallback}
          onMeasured={(metrics) => {
            const { w, h } = size();
            setLine(drawnLine(typing.stepId, metrics, stageFrame({ width: w, height: h }, useEditor.getState().snapshot?.theme)));
          }}
          onNext={(stepId, index) => setTyping({ stepId, start: { offset: 0 }, serial: Date.now(), at: { scene: sceneId, moment: index, ending, answer: null } })}
        />
      )}
      {holding && answerHome && answerIndex !== null && (
        <textarea
          // A new answer gets a new box, which takes the focus once.
          key={answerIndex}
          className="stage-answer-holding"
          data-testid="stage-answer-holding"
          aria-label={t("stage.answer", { n: answerIndex + 1 })}
          // Typing goes on at the end of the answer, as on its button.
          ref={focusHolding}
          value={snapshot ? answers(snapshot.project, answerHome)[answerIndex]?.text ?? "" : ""}
          onChange={(event) => {
            const text = event.target.value.replace(/\n/g, "");
            useEditor.getState().mutateProject((current) => setAnswerText(current, answerHome, answerIndex, text));
            // The word was replaced here: its field opens with the cursor at the end.
            if (answerTyping?.fresh) setAnswerTypingNow({ ...answerTyping, fresh: false });
          }}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.preventDefault();
            if (event.key === "Escape") {
              // Ends the typing only; the answer stays selected.
              event.preventDefault();
              event.stopPropagation();
              setAnswerTyping(null);
              overlay.current?.focus({ preventScroll: true });
            }
          }}
        />
      )}
      {/* Stays between two players: an answer being typed keeps its field and
          the focus, or the letters typed meanwhile would be lost (#2fyyf28c). */}
      {answerHome && answerButtons.length > 0 && mode !== "still" && !scrubbingChip && (
        <StageAnswers
          sceneId={sceneId}
          home={answerHome}
          buttons={answerButtons}
          typing={answerIndex}
          fresh={answerTyping?.fresh ?? false}
          frame={stageFrame({ width: size().w, height: size().h }, snapshot?.theme)}
          onType={(index) => {
            setAnswerTyping(index);
            // The answers moved under the pointer: its old outline would name
            // the wrong one (QA F23).
            setHoveredId(null);
            if (index === null) overlay.current?.focus({ preventScroll: true });
            else select(answerId(index));
          }}
          onFallback={() => {
            setAnswerTyping(null);
            useStage.setState({ note: { text: t("stage.fallback.tags") } });
            useEditor.setState({ requestedStep: { sceneId, step: stepIndex }, requestedField: `options[${answerIndex ?? 0}].label` });
          }}
        />
      )}
      {sessionNote && !note && (
        <StageNote
          key={noteKey(sessionNote)}
          text={typeof sessionNote.text === "function" ? sessionNote.text() : sessionNote.text}
          title={sessionNote.title}
          action={sessionNote.action}
          onGone={closeSessionNote}
        />
      )}
      {note > 0 && (
        <EverySceneNote
          key={`everywhere:${note}`}
          slot={noteSlot}
          text={t("stage.changedEverywhere")}
          action={{ label: t("shell.undo"), run: () => useEditor.getState().undo() }}
          onGone={closeEverywhereNote}
        />
      )}
    </div>
  );
}

const noteKeys = new WeakMap<object, number>();
let nextNoteKey = 1;
/** Each new note object starts its own time. */
function noteKey(note: object): number {
  let key = noteKeys.get(note);
  if (key === undefined) {
    key = nextNoteKey++;
    noteKeys.set(note, key);
  }
  return key;
}

/** The editor's own controls on the stage: clicks there are not for the player. */
const OWN_CONTROLS = ".stage-question, .stage-text-field, .stage-answer-field, .stage-destination, .stage-speaker, .stage-format-place, .stage-menu, .stage-note";

const BOX_HINT_MS = 3000;

function insertLimit(value: number): number {
  return round(Math.min(1, Math.max(0, value)));
}
