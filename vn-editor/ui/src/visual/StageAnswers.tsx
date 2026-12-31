import { useEffect, useRef, useState, type CSSProperties } from "react";
import type { Project } from "../gen/Project";
import { formatCondition } from "../graph/condition";
import { t } from "../i18n";
import { groupSceneMoments, showsExitChoice } from "../scene/moments";
import { sceneListOrder } from "../scene/sceneListOrder";
import { useEditor } from "../store";
import {
  addAnswer,
  answerCondition,
  answers,
  answerToNewScene,
  choiceHome,
  choiceOnStage,
  moveAnswer,
  removeAnswer,
  setAnswerText,
  setDestination,
  type ChoiceHome,
  type Destination,
} from "./stageChoices";
import { answerFits, choiceKey, inParts } from "./answerFit";
import { editorTextWidth, shownCondition } from "./hiddenTag";
import { StageFonts } from "./stageFonts";
import { measureAnswer, type StageClient } from "./stageProtocol";
import { parseLine, retype, writeLine } from "./stageRich";
import { answerRemovedNote, useStage } from "./stageSession";
import type { StageTextMetrics } from "./stageText";
import type { StageFrame } from "./gameFrame";
import { StageTextField, type FieldSelection, type TextFieldApi } from "./StageTextField";
import { StageFormatBar } from "./StageFormat";
import { StageMenu } from "./StageMenu";
import { answersInRow, columnRoom, columnSide, columnTagHeight, cutWords, fitsTwoRows, roomForTwoRows, TWO_ROWS_HEIGHT, destinationsUnder, leastName, TAG_GAP, TAG_SPACE, tagShows } from "./stageTagPlace";
import { physicalLetter } from "./formatKeys";
import type { VisualElementHit, VisualRect } from "./types";

const fonts = new StageFonts();

/** Pause after the last change before the answers are measured again: the
 * warning follows typing without flickering at every letter. */
const FIT_DEBOUNCE_MS = 400;

/** Pause before asking again about answers the player did not measure in time;
 * twice as long after every attempt, up to the second. */
const MEASURE_AGAIN_MS = 1000;
const MEASURE_AGAIN_MAX_MS = 10_000;

/** Answers asked about together; leaves room for the pointer's questions. */
const MEASURED_AT_ONCE = 4;

/** An answer's button: `index` is the answer's number in the choice, `place`
 * its place among the drawn buttons (the player counts those). They differ
 * when a condition hides an earlier answer from a player that can't draw it.
 * `hidden`: the player sees no such button here, its condition is not met. */
export type AnswerButton = { index: number; place: number; rect: VisualRect; hidden?: boolean };

/** Measures every answer of the choice on the stage and tells the panel and
 * the tags which ones spill over their button (`useStage().unfit`). Words
 * being typed stay hidden: the question leaves `hide` out. An old template
 * answers nothing, so nothing is flagged. Returns how wide an answer's longest
 * row is, in the stage's pixels: undefined until the words now on it are
 * measured, null when this player can't measure at all. */
function useAnswerFit(home: ChoiceHome, buttons: AnswerButton[], frame: StageFrame): (button: AnswerButton) => number | null | undefined {
  const [widths, setWidths] = useState<Record<string, number>>({});
  const measures = useStage((state) => state.choiceText);
  const live = useStage((state) => state.mode === "live");
  const client = useStage((state) => (measures ? state.client : null));
  const project = useEditor((state) => state.snapshot?.project);
  const key = choiceKey(home);
  const texts = project ? answers(project, home).map((answer) => answer.text) : [];
  const shape = buttons.map(({ index, place, rect }) => `${index}:${place}:${rect.w.toFixed(4)}:${rect.h.toFixed(4)}`).join(",");
  const wordsKey = ({ index, rect }: AnswerButton) => `${rect.w.toFixed(4)}:${rect.h.toFixed(4)}|${frame.width}x${frame.height}@${frame.scale}|${texts[index]}`;
  const watch = `${key}|${JSON.stringify(texts)}|${shape}|${frame.width}x${frame.height}@${frame.scale}`;
  useEffect(() => {
    if (!client) {
      // A player that can't measure answers: nothing to flag, and nothing to wait for.
      if (!measures && live) useStage.setState({ unfit: { choice: key, answers: [], crowded: false } });
      return;
    }
    let cancelled = false;
    let crowded = false;
    const known = new Map<AnswerButton, { width: number; fits: boolean }>();
    const measure = async (pause: number) => {
      const left = buttons.filter((button) => texts[button.index] !== undefined && !known.has(button));
      await inParts(
        left,
        MEASURED_AT_ONCE,
        async (button) => {
          const { index, place, rect } = button;
          const metrics = await measureAnswer(client, place, texts[index]!, undefined);
          if (!metrics) return;
          crowded ||= metrics.crowded === true;
          known.set(button, {
            width: Math.max(0, ...metrics.lines.map((line) => line.width)) * frame.scale,
            fits: answerFits(metrics, (rect.w * frame.width) / frame.scale),
          });
        },
        () => cancelled,
      );
      if (cancelled) return;
      const unfit = buttons.filter((button) => known.get(button)?.fits === false).map((button) => button.index);
      useStage.setState({ unfit: { choice: key, answers: unfit, crowded } });
      setWidths(Object.fromEntries(Array.from(known, ([button, { width }]) => [wordsKey(button), width])));
      // A busy machine: the player did not answer in time. It still can.
      if (left.some((button) => !known.has(button))) {
        timer = window.setTimeout(() => void measure(Math.min(2 * pause, MEASURE_AGAIN_MAX_MS)), pause);
      }
    };
    let timer = window.setTimeout(() => void measure(MEASURE_AGAIN_MS), FIT_DEBOUNCE_MS);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
    // `watch` stands for everything the measurement depends on.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, measures, live, watch]);
  useEffect(() => () => {
    if (useStage.getState().unfit?.choice === key) useStage.setState({ unfit: null });
  }, [key]);
  return (button) => (measures ? widths[wordsKey(button)] : null);
}

/** The widest tag beside a button, unless it says why the answer is hidden. */
const TAG_MAX = 180;
/** A tag with no room for the scene's name. */
const ARROW = "→";

/** Width of an answer's tag (`.stage-destination-button`): its padding, border
 * and gaps, the mark ("hidden · if …") at 10.5 px, the destination at 12 px. */
function tagWidth(mark: string | null, lead: string, spills: boolean): number {
  return Math.ceil((lead === ARROW ? 10 : 16) + 2 + (mark === null ? 0 : 8 + 4 + editorTextWidth(mark, 10.5)) + (spills ? 16 : 0) + editorTextWidth(lead, 12)) + 2;
}

const percent = (rect: VisualRect): CSSProperties => ({
  left: `${rect.x * 100}%`,
  top: `${rect.y * 100}%`,
  width: `${rect.w * 100}%`,
  height: `${rect.h * 100}%`,
});

/** The choice whose answers are on the stage (`choiceOnStage`): the scene's
 * ending when the stage shows it, else the selected choice step, else the
 * one the player reports, else the scene's last choice. */
export function homeOnStage(
  project: Project,
  sceneId: string,
  stepIndex: number,
  hit: VisualElementHit | undefined,
  exitSelected: boolean,
): ChoiceHome | null {
  const reported = hit ? choiceHome(project, hit.scene_id ?? sceneId, hit.step_id, hit.field) : null;
  const scene = project.scenes[sceneId];
  const exitShown = scene ? showsExitChoice(groupSceneMoments(scene.steps, scene.exit), stepIndex, exitSelected) : false;
  return choiceOnStage(project, sceneId, stepIndex, reported, exitShown);
}

/** Answers typed on their buttons, and a tag beside each that says where it
 * leads. Tags are the editor's: the game does not show them. */
export function StageAnswers({
  sceneId,
  home,
  buttons,
  typing,
  fresh = false,
  frame,
  onType,
  onFallback,
}: {
  sceneId: string;
  home: ChoiceHome;
  /** The answer buttons on the stage, by answer. */
  buttons: AnswerButton[];
  typing: number | null;
  /** The answer being typed is a new choice's: its default word is selected. */
  fresh?: boolean;
  frame: StageFrame;
  onType: (index: number | null) => void;
  onFallback: () => void;
}) {
  const project = useEditor((state) => state.snapshot?.project);
  const [menu, setMenu] = useState<number | null>(null);
  const wordsWidth = useAnswerFit(home, buttons, frame);
  const unfit = useStage((state) => (state.unfit?.choice === choiceKey(home) ? state.unfit.answers : null));
  if (!project) return null;
  const list = answers(project, home);
  const order = sceneListOrder(project);
  const titleOf = (id: string) => project.scenes[id]?.title || id;

  const lead = (index: number, to: Destination | "new") => {
    setMenu(null);
    const store = useEditor.getState();
    if (to !== "new") {
      store.mutateProject((current) => setDestination(current, home, index, to));
      return;
    }
    const current = store.snapshot?.project;
    if (!current) return;
    const made = answerToNewScene(current, home, index, t("stage.newScene"));
    store.mutateProject(() => made.project);
    const name = made.project.scenes[made.sceneId]?.title ?? made.sceneId;
    useStage.setState({
      note: { text: t("stage.sceneMade", { name }), action: { label: t("stage.openScene"), run: () => useEditor.getState().openSceneInEditor(made.sceneId) } },
    });
  };

  const rects = buttons.map((button) => button.rect);
  const row = answersInRow(rects);
  const under = row && destinationsUnder(rects, frame);

  /** What the tag of an answer says, whole and without its condition. */
  const tagOf = ({ index, hidden = false }: AnswerButton) => {
    const answer = list[index];
    if (!answer) return null;
    const unset = answer.to !== "continue" && !project.scenes[answer.to.scene];
    const label = answer.to === "continue" ? t("stage.goesOn") : unset ? t("stage.whereTo") : titleOf(answer.to.scene);
    const leadTo = (name: string) => (unset ? name : `${ARROW} ${name}`);
    const mark = hidden ? t("stage.hidden") : answer.conditional ? t("stage.conditional") : null;
    const spills = unfit?.includes(index) ?? false;
    return { answer, unset, label, lead: leadTo(label), mark, spills, least: tagWidth(mark, leadTo(leastName(label)), spills) };
  };
  const items = rects.map((rect) => ({ left: rect.x * frame.width, top: rect.y * frame.height, width: rect.w * frame.width, height: rect.h * frame.height }));
  const side = row ? "right" : columnSide(frame, items, buttons.map((button) => tagOf(button)?.least ?? 0));
  const tagHeight = row ? undefined : columnTagHeight(items);
  const tall = roomForTwoRows(frame, items, row ? (under ? "row-under" : "row-over") : side);

  const remove = (index: number) => {
    const latest = useEditor.getState().snapshot?.project;
    const text = (latest && answers(latest, home)[index]?.text) ?? "";
    useEditor.getState().mutateProject((current) => removeAnswer(current, home, index));
    answerRemovedNote(text, index);
  };

  return (
    <>
      {buttons.map((button, at) => {
        const { index, place, rect, hidden = false } = button;
        const said = tagOf(button);
        const item = items[at];
        if (!said || !item) return null;
        const { answer, unset, label, lead: fullLead, spills } = said;
        const where = answer.to === "continue" || unset ? label : t("stage.leadsToScene", { name: label });
        const condition = hidden ? formatCondition(answerCondition(project, home, index), project) : "";
        const why = (shown: string | null) => (shown ? t("stage.hiddenIf", { condition: shown }) : t("stage.hidden"));
        // The words being typed change faster than they are measured.
        const words = side !== "inside" ? null : typing === index ? undefined : wordsWidth(button);
        const free = row ? item.width : words === undefined ? 0 : columnRoom(frame, item, side, words);
        const shows = row ? "name" : tagShows(free, { least: said.least, marked: tagWidth(said.mark, ARROW, spills), arrow: tagWidth(null, ARROW, false) });
        const room = !row && side !== "inside" && !hidden ? Math.min(TAG_MAX, free ?? 0) : free ?? 0;
        // The condition goes first, then the end of the scene's name; on a
        // button also the name and the mark, and the tag itself.
        const named = shows === "name";
        const marked = named || shows === "marks";
        const mark = !marked ? null : hidden && named ? why(shownCondition(condition, room, (text) => tagWidth(why(text), fullLead, spills))) : said.mark;
        const forLead = room - tagWidth(mark, "", spills);
        const measured = (text: string) => editorTextWidth(text, 12);
        const twoRows = named && tall && measured(fullLead) > forLead && fitsTwoRows(fullLead, forLead, measured);
        const shownLead = twoRows ? fullLead : named ? cutWords(fullLead, forLead, measured) : ARROW;
        const title = [
          !marked && spills ? t("stage.answerSpills") : null,
          !marked && !hidden && answer.conditional ? t("stage.conditionalHint") : null,
          hidden ? `${why(condition)} ${fullLead}` : shownLead !== fullLead ? fullLead : null,
        ].filter(Boolean).join("\n");
        const destinationPlace: CSSProperties = row
          ? { left: `${(rect.x + rect.w / 2) * 100}%`, maxWidth: `${rect.w * 100}%`, ...(under ? { top: `calc(${(rect.y + rect.h) * 100}% + ${TAG_SPACE}px)` } : { bottom: `calc(${(1 - rect.y) * 100}% + ${TAG_SPACE}px)` }) }
          : {
              top: `${(rect.y + rect.h / 2) * 100}%`,
              ...(side === "right" ? { left: `calc(${(rect.x + rect.w) * 100}% + ${TAG_GAP}px)` }
                : { right: `calc(${(1 - rect.x - (side === "inside" ? rect.w : 0)) * 100}% + ${TAG_GAP}px)` }),
            };
        return (
          <div key={index}>
            {typing === index && (
              <AnswerOnButton
                key={`${home.kind}-${index}`}
                place={place}
                text={answer.text}
                whole={fresh}
                rect={rect}
                others={rects.filter((_, other) => other !== at)}
                frame={frame}
                onText={(text) => useEditor.getState().mutateProject((current) => setAnswerText(current, home, index, text))}
                onEnter={() => {
                  useEditor.getState().endHistoryGroup();
                  useEditor.getState().mutateProject((current) => addAnswer(current, home, index));
                  onType(index + 1);
                }}
                onRemove={() => {
                  if (list.length <= 1) {
                    useStage.setState({ note: { text: t("stage.lastAnswer") } });
                    return;
                  }
                  remove(index);
                  // On to the answer before it on the stage: a hidden one has no button.
                  onType(buttons[at - 1]?.index ?? null);
                }}
                onMove={(by) => {
                  const to = index + by;
                  if (to < 0 || to >= list.length) return;
                  useEditor.getState().mutateProject((current) => moveAnswer(current, home, index, to));
                  onType(to);
                }}
                onClose={() => {
                  // An answer left without words goes, as with Delete (Undo brings it back).
                  const latest = useEditor.getState().snapshot?.project;
                  const now = latest ? answers(latest, home) : [];
                  if (now.length > 1 && now[index]?.text.trim() === "") remove(index);
                  onType(null);
                }}
                onFallback={onFallback}
              />
            )}
            {hidden && <div className="stage-answer-hidden" style={percent(rect)} data-testid={`stage-answer-hidden-${index}`} />}
            {shows && <div
              className={`stage-destination${row ? " row" : ""}`}
              style={destinationPlace}
              data-testid={`stage-destination-${index}`}
            >
              <button
                type="button"
                title={title || undefined}
                style={twoRows ? { height: TWO_ROWS_HEIGHT } : tagHeight === undefined ? undefined : { height: tagHeight }}
                className={`stage-destination-button${shownLead === ARROW ? " arrow" : ""}${answer.to === "continue" ? " here" : ""}${unset ? " unset" : ""}${twoRows ? " two-rows" : ""}`}
                aria-haspopup="menu"
                aria-expanded={menu === index}
                aria-label={`${t("stage.answer", { n: index + 1 })}: ${where}${hidden ? `. ${why(condition)}` : ""}${spills ? `. ${t("stage.answerSpills")}` : ""}`}
                onClick={() => setMenu(menu === index ? null : index)}
              >
                {spills && marked && (
                  <i className="stage-fit-mark" role="img" aria-label={t("stage.answerSpills")} title={t("stage.answerSpills")} data-testid={`stage-answer-spills-${index}`}>
                    ⚠
                  </i>
                )}
                {hidden && marked && <em data-testid={`stage-answer-hidden-if-${index}`}>{mark}</em>}
                {!hidden && marked && answer.conditional && <em title={t("stage.conditionalHint")}>{t("stage.conditional")}</em>}
                <span style={twoRows ? { width: Math.floor(forLead) } : undefined}>{shownLead}</span>
              </button>
              {menu === index && (
                <StageMenu role="menu" label={t("stage.leadsTo")} testId="stage-destination-menu" end={side !== "right"} onClose={() => setMenu(null)}>
                  {home.kind === "step" && (
                    <li><button type="button" role="menuitemradio" aria-checked={answer.to === "continue"} onClick={() => lead(index, "continue")}>{t("stage.goesOn")}</button></li>
                  )}
                  {order.filter((id) => id !== sceneId || home.kind === "exit").map((id) => (
                    <li key={id}>
                      <button type="button" role="menuitemradio" aria-checked={answer.to !== "continue" && answer.to.scene === id} onClick={() => lead(index, { scene: id })}>
                        {titleOf(id)}
                      </button>
                    </li>
                  ))}
                  <li className="separated"><button type="button" role="menuitem" onClick={() => lead(index, "new")} data-testid="stage-new-scene">+ {t("stage.newScene")}</button></li>
                </StageMenu>
              )}
            </div>}
          </div>
        );
      })}
    </>
  );
}

type AnswerProps = {
  text: string;
  /** The field opens with all its words selected. */
  whole?: boolean;
  rect: VisualRect;
  onText: (text: string) => void;
  onEnter: () => void;
  onRemove: () => void;
  onMove: (by: number) => void;
  onClose: () => void;
  onFallback: () => void;
};

/** An answer typed on the game's own button: its art stays, the words are
 * in the button's font, size and colour, where the player draws them (like a
 * line, see `StageTextField`). A player that can't measure answers (an old
 * template), or a font that can't load, gets the editor's own box instead. */
function AnswerOnButton({ place, frame, others, ...props }: AnswerProps & { place: number; frame: StageFrame; others: VisualRect[] }) {
  // A player that can't measure answers (an old template) says so up front:
  // straight to the editor's own box, no wait for a reply that never comes.
  // One that has just come has not said yet: the field stays as it is till then.
  const unknown = useStage((state) => state.mode === "pending");
  const measures = useStage((state) => state.choiceText || state.mode === "pending");
  const client = useStage((state) => (measures ? state.client : null));
  const [metrics, setMetrics] = useState<StageTextMetrics | "own" | null>(null);
  const [closing, setClosing] = useState(false);
  const [api, setApi] = useState<TextFieldApi | null>(null);
  const [selection, setSelection] = useState<FieldSelection | null>(null);
  const latest = useRef(props);
  latest.current = props;

  useEffect(() => {
    if (unknown) return;
    let cancelled = false;
    if (!client || parseLine(props.text) === null) {
      setMetrics("own");
      return;
    }
    void measureAnswer(client, place, props.text, false).then((answer) => {
      if (!cancelled) setMetrics(answer ?? "own");
    });
    return () => { cancelled = true; };
    // Measured once per answer; later edits are the field's own.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [client, place, unknown]);

  // A new preview of the edit draws the button again: keep its words hidden.
  useEffect(() => {
    if (!client || !metrics || metrics === "own") return;
    const timer = window.setTimeout(() => void client.choiceText(place, true), 250);
    return () => window.clearTimeout(timer);
  }, [client, place, metrics, props.text]);

  if (metrics === null) return null;
  if (metrics === "own" || !client) return <AnswerField {...props} frameHeight={frame.height} />;
  /** Stop typing once the player shows what was typed: no jump at the end. */
  const close = () => {
    if (closing) return;
    setClosing(true);
    void measureAnswer(client, place, latest.current.text, true).then(() => latest.current.onClose());
  };
  return (
    <>
      <StageTextField
        client={client}
        fonts={fonts}
        metrics={metrics}
        source={props.text}
        frame={frame}
        start={{ offset: parseLine(props.text)?.text.length ?? 0, whole: props.whole }}
        mode="answer"
        onHide={(hidden) => void client.choiceText(place, hidden)}
        onChange={props.onText}
        onEnter={() => props.onEnter()}
        onRemove={props.onRemove}
        onMove={props.onMove}
        onClose={close}
        onFallback={() => setMetrics("own")}
        onApi={setApi}
        onSelect={setSelection}
      />
      {api && selection && (
        <StageFormatBar
          state={selection.style}
          edit={(change, options) => api.edit(change, options)}
          wait={selection.wait}
          words={selection.words}
          context="answer"
          x={selection.x}
          top={props.rect.y - 24 / frame.height}
          bottom={props.rect.y + props.rect.h}
          others={others}
          stage={frame}
        />
      )}
    </>
  );
}

/** The words of an answer in the editor's own box over its button (old
 * templates, or a font the stage can't load). Formatting stays as it is. */
function AnswerField({
  text,
  whole = false,
  rect,
  frameHeight,
  onText,
  onEnter,
  onRemove,
  onMove,
  onClose,
  onFallback,
}: {
  text: string;
  whole?: boolean;
  rect: VisualRect;
  frameHeight: number;
  onText: (text: string) => void;
  onEnter: () => void;
  onRemove: () => void;
  onMove: (by: number) => void;
  onClose: () => void;
  onFallback: () => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const doc = useRef(parseLine(text));
  const written = useRef(text);
  if (text !== written.current) {
    written.current = text;
    doc.current = parseLine(text);
  }
  useEffect(() => {
    if (!doc.current) onFallback();
    else {
      input.current?.focus({ preventScroll: true });
      if (whole) input.current?.select();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!doc.current) return null;
  return (
    <input
      ref={input}
      className="stage-answer-field"
      style={{ ...percent(rect), fontSize: Math.max(11, Math.min(18, rect.h * frameHeight * 0.3)) }}
      value={doc.current.text}
      aria-label={t("stage.answer", { n: "" }).trim()}
      aria-description={t("stage.answerKeys")}
      data-testid="stage-answer-field"
      data-history="project"
      spellCheck={false}
      onChange={(event) => {
        const next = retype(doc.current!, event.target.value, event.target.selectionStart ?? undefined);
        doc.current = next;
        written.current = writeLine(next);
        onText(written.current);
      }}
      onKeyDown={(event) => {
        event.stopPropagation();
        if (event.nativeEvent.isComposing) return;
        const key = physicalLetter(event.nativeEvent);
        if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
          event.preventDefault();
          if (key === "y" || event.shiftKey) useEditor.getState().redo();
          else useEditor.getState().undo();
        } else if (event.key === "Enter") {
          event.preventDefault();
          onEnter();
        } else if (event.key === "Escape") {
          event.preventDefault();
          onClose();
        } else if (event.key === "Backspace" && event.currentTarget.value === "") {
          event.preventDefault();
          onRemove();
        } else if (event.altKey && (event.key === "ArrowUp" || event.key === "ArrowDown")) {
          event.preventDefault();
          onMove(event.key === "ArrowUp" ? -1 : 1);
        }
      }}
    />
  );
}
