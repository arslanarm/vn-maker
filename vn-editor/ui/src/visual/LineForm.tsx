import { useEffect, useRef } from "react";
import type { Project } from "../gen/Project";
import type { Step } from "../gen/Step";
import { t } from "../i18n";
import { useEditor } from "../store";
import { characterName } from "../scene/moments";
import { ControlRow, Segments } from "../v2/controls";
import { FormatControls, type FormatEdit } from "./StageFormat";
import { physicalLetter } from "./formatKeys";
import { RichTextField } from "./RichTextField";
import { lineTextRows } from "./stageLines";
import { parseLine, styleIn, writeLine } from "./stageRich";
import { useStage } from "./stageSession";

export type LineStepData = Extract<Step, { type: "line" }> & {
  presentation?: string;
  caption_style?: string;
};

/** The v2 form of a line: speaker, how it is shown, the words and their
 * markup. Used by the scene's line panel and by a line sub-step in examine. */
export function LineForm({
  project,
  sceneId,
  step,
  onChange,
  variant = "panel",
  fieldPrefix = "",
}: {
  project: Project;
  sceneId: string;
  step: LineStepData;
  onChange: (next: Step) => void;
  variant?: "panel" | "substep";
  fieldPrefix?: string;
}) {
  const theme = useEditor((state) => state.snapshot?.theme);
  const field = useStage((state) => state.textField);
  const asTextState = useStage((state) => state.lineText === step.id);
  const reason = useStage((state) => state.lineTextReason);
  const caret = useStage((state) => state.lineTextCaret);
  const speakerLit = useStage((state) => variant === "panel" && state.speakerOf === step.id);
  const speakerField = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (speakerLit) speakerField.current?.scrollIntoView({ block: "nearest" });
  }, [speakerLit]);
  const change = (next: LineStepData) => onChange(next as Step);
  const doc = parseLine(step.text);
  const write = (text: string) => change({ ...step, text });
  const edit: FormatEdit = variant === "panel" && field
    ? (apply, options) => field.api.edit(apply, options)
    : (apply) => {
        if (doc) write(writeLine(apply(doc, 0, doc.text.length)));
      };
  const presentation = step.presentation === "caption" ? "caption" : "box";
  const styles = Object.keys(
    ((theme as { captions?: { styles?: Record<string, unknown> } } | null | undefined)?.captions?.styles ?? {}),
  );
  if (!styles.includes("default")) styles.unshift("default");
  const captionStyle = step.caption_style && styles.includes(step.caption_style) ? step.caption_style : "default";
  const remembered = useRef<string | null>(step.speaker ?? null);
  const asText = variant === "panel" && asTextState;
  return (
    <div className="stage-line-form" style={{ display: "contents" }}>
      {presentation !== "caption" && (
        <ControlRow label={t("stage.speaker")} scope="here" lit={speakerLit}>
          <select
            ref={speakerField}
            className="v2-field"
            aria-label={t("stage.speaker")}
            value={step.speaker ?? ""}
            data-testid={variant === "substep" ? "substep-line-speaker" : "stage-panel-speaker"}
            data-issue-field={`${fieldPrefix}speaker`}
            onChange={(event) => {
              const speaker = event.target.value || null;
              if (speaker) remembered.current = speaker;
              const next = { ...step } as LineStepData;
              if (speaker) next.speaker = speaker;
              else delete next.speaker;
              change(next);
            }}
          >
            {Object.keys(project.characters ?? {}).map((id) => (
              <option key={id} value={id}>{characterName(project, id)}</option>
            ))}
            <option value="">{t("stage.noName")}</option>
          </select>
        </ControlRow>
      )}
      <ControlRow label={t("stage.showAs")} scope="here">
        <Segments
          label={t("stage.showAs")}
          value={presentation}
          options={[
            { value: "box", label: t("stage.showAs.box") },
            { value: "caption", label: t("scene.caption") },
          ]}
          onChange={(next) => {
            const updated = { ...step } as LineStepData;
            if (next === "caption") {
              updated.presentation = "caption";
              updated.caption_style = captionStyle;
              delete updated.speaker;
            } else {
              delete updated.presentation;
              delete updated.caption_style;
              if (remembered.current) updated.speaker = remembered.current;
              else delete updated.speaker;
            }
            change(updated);
          }}
        />
      </ControlRow>
      {presentation === "caption" && (
        <ControlRow label={t("scene.captionStyle")} scope="here">
          <select
            className="v2-field"
            aria-label={t("scene.captionStyle")}
            data-testid="stage-caption-style"
            data-issue-field={`${fieldPrefix}caption_style`}
            value={captionStyle}
            onChange={(event) => change({ ...step, caption_style: event.target.value })}
          >
            {styles.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </ControlRow>
      )}
      {variant === "substep" ? (
        <RichTextField
          source={step.text}
          onChange={write}
          ariaLabel={t("stage.lineText")}
          dataIssueField={`${fieldPrefix}text`}
          testId="substep-line-text"
          multiline
          context="line"
          label={t("stage.lineText")}
          formatHint={t("stage.format.hintField")}
        />
      ) : (
        <>
          {asText && (
            <LineAsText
              text={step.text}
              onText={write}
              reason={reason}
              issueField={`${fieldPrefix}text`}
              testId="stage-line-text"
              autoFocus
              caret={caret}
              onCaretConsumed={() => useStage.setState({ lineTextCaret: null })}
              onClose={() => useStage.setState({ lineText: null })}
            />
          )}
          {doc && asText ? (
            // Formatting works on the stage; the box takes the words as text.
            <fieldset className="stage-format-off" disabled>
              <FormatControls state={styleIn(doc, 0, doc.text.length)} edit={edit} wait={0} words={false} variant="panel" />
              <p className="stage-format-hint" data-testid="stage-format-as-text">{t("stage.format.asText")}</p>
            </fieldset>
          ) : doc ? (
            <FormatControls
              state={field?.state ?? styleIn(doc, 0, doc.text.length)}
              edit={edit}
              wait={field ? field.wait : null}
              words={field ? field.words : true}
              variant="panel"
            />
          ) : (
            <p className="stage-format-hint">{t("stage.fallback.tags")}</p>
          )}
        </>
      )}
    </div>
  );
}

/** The words of the line as written, tags and all: where a line the stage
 * can't type (or a line sub-step in examine) is edited. */
function LineAsText({
  text,
  onText,
  reason = null,
  issueField,
  testId,
  autoFocus = false,
  caret = null,
  onCaretConsumed,
  onClose,
}: {
  text: string;
  onText: (text: string) => void;
  reason?: string | null;
  issueField: string;
  testId: string;
  autoFocus?: boolean;
  caret?: number | null;
  onCaretConsumed?: () => void;
  onClose?: () => void;
}) {
  const area = useRef<HTMLTextAreaElement>(null);
  useEffect(() => {
    const node = area.current;
    if (!node || !autoFocus) return;
    node.focus({ preventScroll: true });
    if (caret !== null) {
      const at = Math.min(caret, node.value.length);
      node.setSelectionRange(at, at);
      onCaretConsumed?.();
    } else {
      node.setSelectionRange(0, 0);
      node.scrollTop = 0;
    }
    node.scrollIntoView({ block: "nearest" });
    // Only when this box mounts/opens as text.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <label className="stage-line-text">
      <span data-testid={testId === "stage-line-text" ? "stage-line-text-why" : undefined}>
        {reason ? t(`stage.asText.${reason}` as Parameters<typeof t>[0]) : t("stage.lineAsText")}
      </span>
      <textarea
        ref={area}
        className="v2-field"
        aria-label={t("stage.lineAsText")}
        value={text}
        rows={lineTextRows(text)}
        spellCheck={false}
        data-issue-field={issueField}
        data-testid={testId}
        data-history="project"
        onChange={(event) => onText(event.target.value)}
        onKeyDown={(event) => {
          const key = physicalLetter(event.nativeEvent);
          if ((event.ctrlKey || event.metaKey) && !event.altKey && (key === "z" || key === "y")) {
            event.preventDefault();
            const store = useEditor.getState();
            if (key === "y" || event.shiftKey) store.redo();
            else store.undo();
            return;
          }
          if (event.key !== "Escape" || !onClose) return;
          event.preventDefault();
          onClose();
        }}
      />
    </label>
  );
}
