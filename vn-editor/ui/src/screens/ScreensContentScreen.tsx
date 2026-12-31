import { useEffect, useRef, useState } from "react";
import { askConfirm } from "../confirm";
import { contentActionsNow } from "../project/screensContentNow";
import { storedScreens } from "../v2/storedNow";
import type { AssetEntry } from "../api/types";
import type { Issue } from "../gen/Issue";
import type { Screens } from "../gen/Screens";
import type { Variable } from "../gen/Variable";
import type { IdCollection } from "../project/screensEdit";
import {
  DEFAULT_EXTRAS_ORDER,
  addAchievement,
  addCreditBlock,
  addCreditPage,
  addHelpRow,
  addHelpSection,
  addJukeboxTrack,
  achievementReferenceCount,
  addSplashEntry,
  effectiveExtrasOrder,
  idError,
  removeAchievement,
  removeCreditBlock,
  removeCreditPage,
  removeHelpRow,
  removeHelpSection,
  removeJukeboxTrack,
  removeSplashEntry,
  updateAchievement,
  updateCreditBlock,
  updateCreditPage,
  updateHelpRow,
  updateHelpSection,
  updateJukeboxTrack,
  updateSplashEntry,
  type ExtraCollection,
} from "../project/screensEdit";
import { emptyScreens, screensHaveContent } from "../project/screens";
import {
  AUDIO_UNAVAILABLE,
  loadAudioSupport,
  startAudioPreview,
  type AudioPreviewStatus,
} from "../assets/audio";
import { invalidatePreview, previewFor } from "../assets/preview";
import { AssetPicker } from "../components/AssetPicker";
import { ConditionsEditor } from "../components/ConditionsEditor";
import { issueText } from "../problems/translate";
import { presentIssue } from "../problems/present";
import { screensIssuesForField } from "../problems/fieldIssues";
import { getLocale } from "../i18n";
import { DetailsFold } from "../components/DetailsFold";
import { t, tp } from "../i18n";
import { useCommitOnSave } from "../commitOnSave";
import { useEditor } from "../store";
import { useFocusPathSender } from "../visual/focus-path";

function focusBase(field: string): string {
  if (field.startsWith("extras_order")) return "extras_order";
  const item = field.match(/^(splash|help|credits|achievements)\[(\d+)\]/);
  if (item) {
    let base = `${item[1]}[${item[2]}]`;
    const rest = field.slice(item[0].length);
    if (item[1] === "help") {
      const row = rest.match(/^\.rows\[(\d+)\]/);
      if (row) base += row[0];
    }
    if (item[1] === "credits") {
      const block = rest.match(/^\.sections\[(\d+)\]/);
      if (block) base += block[0];
    }
    return base;
  }
  const track = field.match(/^jukebox\.tracks\[(\d+)\]/);
  if (track) return track[0];
  return field;
}

function FieldIssues({ issues, field, exact = false }: { issues: Issue[]; field: string; exact?: boolean }) {
  const list = screensIssuesForField(issues, field, exact);
  if (list.length === 0) return null;
  return (
    <div className="screens-issues">
      {list.map((issue, index) => (
        <div key={`${issue.field}-${issue.message}-${index}`}>
          <p
            className={issue.severity === "error" ? "error-text screens-issue" : "muted screens-warning screens-issue"}
            data-screens-issue-field={issue.field}
          >
            {issueText(issue)}
          </p>
          <DetailsFold details={presentIssue(issue, getLocale()).details} className="inline-details" />
        </div>
      ))}
    </div>
  );
}

function MoveButtons({
  index,
  count,
  label,
  onMove,
}: {
  index: number;
  count: number;
  label: string;
  onMove: (from: number, to: number) => void;
}) {
  return (
    <span className="screens-move">
      <button
        type="button"
        className="icon"
        disabled={index === 0}
        title={t("screens.moveUp")}
        aria-label={`${t("screens.moveUp")}: ${label}`}
        data-move="up"
        onClick={() => onMove(index, index - 1)}
      >
        ↑
      </button>
      <button
        type="button"
        className="icon"
        disabled={index >= count - 1}
        title={t("screens.moveDown")}
        aria-label={`${t("screens.moveDown")}: ${label}`}
        data-move="down"
        onClick={() => onMove(index, index + 1)}
      >
        ↓
      </button>
    </span>
  );
}

function IdField({
  screen,
  collection,
  index,
  value,
  field,
  issues,
  onChange,
}: {
  screen: Screens;
  collection: IdCollection;
  index: number;
  value: string;
  field: string;
  issues: Issue[];
  onChange: (value: string) => void;
}) {
  const error = idError(screen, collection, index, value);
  return (
    <div className="field">
      <label>
        {t("screens.id")}
        <input
          value={value}
          data-issue-field={field}
          data-screens-id={collection}
          aria-invalid={error ? true : undefined}
          onChange={(event) => onChange(event.target.value)}
        />
      </label>
      {error ? (
        <p className="error-text" role="alert">
          {t(`screens.idError.${error}` as Parameters<typeof t>[0])}
        </p>
      ) : (
        <FieldIssues issues={issues} field={field} />
      )}
    </div>
  );
}

function AchievementIdField({
  screen,
  index,
  value,
  field,
  issues,
}: {
  screen: Screens;
  index: number;
  value: string;
  field: string;
  issues: Issue[];
}) {
  const [draft, setDraft] = useState(value);
  const historyRevision = useEditor((state) => state.historyRevision);
  useEffect(() => setDraft(value), [value, historyRevision]);
  const error = idError(screen, "achievements", index, draft);
  const commit = () => {
    if (draft === value || error) return;
    contentActionsNow(useEditor.getState(), screen, storedScreens).renameAchievement(index, draft);
  };
  useCommitOnSave(commit);
  return (
    <div className="field">
      <label>
        {t("screens.id")}
        <input
          value={draft}
          data-issue-field={field}
          data-screens-id="achievements"
          aria-invalid={error ? true : undefined}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") commit();
          }}
        />
      </label>
      {error ? (
        <p className="error-text" role="alert">
          {t(`screens.idError.${error}` as Parameters<typeof t>[0])}
        </p>
      ) : (
        <FieldIssues issues={issues} field={field} />
      )}
      {!error && draft !== value && <p className="muted">{t("screens.idRenameHint")}</p>}
    </div>
  );
}

function TrackAudioPreview({ asset }: { asset: string }) {
  const [status, setStatus] = useState<AudioPreviewStatus | null>(null);
  const [playing, setPlaying] = useState(false);
  const stopAudio = useRef<(() => void) | null>(null);
  const token = useRef(0);
  const [version, setVersion] = useState(0);

  useEffect(() => {
    const refresh = () => {
      if (asset) invalidatePreview(asset);
      setVersion((current) => current + 1);
    };
    window.addEventListener("vn-assets-changed", refresh);
    return () => window.removeEventListener("vn-assets-changed", refresh);
  }, [asset]);

  useEffect(() => {
    token.current += 1;
    stopAudio.current?.();
    stopAudio.current = null;
    setPlaying(false);
    setStatus(null);
  }, [asset, version]);

  useEffect(() => () => stopAudio.current?.(), []);

  const stop = () => {
    token.current += 1;
    stopAudio.current?.();
    stopAudio.current = null;
    setPlaying(false);
  };

  return (
    <div className="screens-audio-preview">
      <button
        type="button"
        className="small"
        disabled={!asset}
        onClick={() => {
          if (playing) {
            stop();
            return;
          }
          const current = (token.current += 1);
          setStatus(null);
          void Promise.all([
            previewFor(asset),
            loadAudioSupport(useEditor.getState().api),
          ]).then(([url, support]) => {
            if (!url || current !== token.current) return;
            stopAudio.current?.();
            setPlaying(true);
            stopAudio.current = startAudioPreview(url, {
              available: support.available,
              unavailableMessage:
                !support.reason || support.reason === AUDIO_UNAVAILABLE
                  ? t("audio.unavailable")
                  : support.reason,
              onStatus: (next) => {
                setStatus(next);
                if (next.state === "unavailable") setPlaying(false);
              },
            });
          });
        }}
      >
        {playing ? `■ ${t("screens.stop")}` : `▶ ${t("screens.play")}`}
      </button>
      {status?.state === "unavailable" && (
        <p className="error-text" role="alert">
          {status.message}
        </p>
      )}
    </div>
  );
}

function SectionHeading({
  title,
  count,
  addLabel,
  onAdd,
  sectionKey,
}: {
  title: string;
  count: number;
  addLabel: string;
  onAdd: () => void;
  sectionKey: string;
}) {
  return (
    <div className="row spread screens-section-head">
      <h3>
        {title} <span className="badge">{count}</span>
      </h3>
      <button type="button" className="small" onClick={onAdd} data-screens-add={sectionKey}>
        {addLabel}
      </button>
    </div>
  );
}

export function ScreensContentScreen() {
  const screens = useEditor((state) => state.snapshot?.screens ?? null);
  const issues = useEditor((state) => state.snapshot?.issues ?? []);
  const assets = useEditor((state) => state.snapshot?.assets ?? []);
  const variables = useEditor((state) => state.snapshot?.project.meta.variables ?? []);
  const requested = useEditor((state) => state.requestedScreensField);
  const clearRequested = useEditor((state) => state.clearRequestedScreensField);
  const [focused, setFocused] = useState<string | null>(null);
  const [openSections, setOpenSections] = useState<Record<string, boolean>>({
    splash: true,
    help: true,
    credits: true,
    jukebox: true,
    achievements: true,
    extras: true,
  });

  useEffect(() => {
    if (!requested) return;
    const base = focusBase(requested);
    setFocused(base);
    const section = base.startsWith("help")
      ? "help"
      : base.startsWith("credits")
        ? "credits"
        : base.startsWith("jukebox")
          ? "jukebox"
          : base.startsWith("achievements")
            ? "achievements"
            : base.startsWith("splash")
              ? "splash"
              : "extras";
    setOpenSections((current) => ({ ...current, [section]: true }));
    const selectionAtRequest = useEditor.getState().visualSelectedId;
    const activeAtRequest = document.activeElement as HTMLElement | null;
    const frame = requestAnimationFrame(() => {
      // A preview selection or a user focus made after the request wins over
      // the pending focus target (e.g. the palette inserted an item, then the
      // user picked another preview section or form field before this frame).
      const active = document.activeElement as HTMLElement | null;
      const activeField =
        active?.closest<HTMLElement>("[data-screens-field]")?.dataset.screensField ?? null;
      const focusedOtherField = activeField !== null && activeField !== base && activeField !== requested;
      const focusMovedInsideForm =
        active !== null &&
        active !== document.body &&
        active !== activeAtRequest &&
        active.closest(".screens-content") !== null;
      if (
        useEditor.getState().visualSelectedId !== selectionAtRequest ||
        focusedOtherField ||
        focusMovedInsideForm
      ) {
        clearRequested();
        return;
      }
      const exact = document.querySelector<HTMLElement>(
        `[data-screens-field="${requested}"]`,
      );
      const element = exact ?? document.querySelector<HTMLElement>(
        `[data-screens-field="${base}"]`,
      );
      element?.scrollIntoView({ block: "center" });
      const control = exact
        ? exact.matches("input, textarea, select, button")
          ? exact
          : exact.querySelector<HTMLElement>("select, textarea, input, button")
        : element?.querySelector<HTMLElement>("input, textarea, select, button");
      control?.focus();
      clearRequested();
    });
    return () => cancelAnimationFrame(frame);
  }, [requested, clearRequested]);

  const current = screens ?? emptyScreens();
  const splash = current.splash ?? [];
  const help = current.help ?? [];
  const credits = current.credits ?? [];
  const tracks = current.jukebox?.tracks ?? [];
  const achievements = current.achievements ?? [];
  const extras = effectiveExtrasOrder(current);
  const hasExtrasContent = screensHaveContent(current);
  // Each action finds the drawn entry again in the store's screens (#n4dmst45).
  const store = contentActionsNow(useEditor.getState(), screens, storedScreens);

  const focusPath = useFocusPathSender(null);

  const fieldProps = (base: string) => ({
    "data-screens-field": base,
    className: focused === base ? "screens-item focused" : "screens-item",
  });

  return (
    <div
      className="screens-content"
      onFocusCapture={(event) => {
        const node = (event.target as HTMLElement).closest<HTMLElement>("[data-screens-field]");
        const path = node?.dataset.screensField;
        if (path) {
          focusPath(path, "screens");
        }
      }}
      onBlurCapture={(event) => {
        const next = event.relatedTarget as HTMLElement | null;
        if (next && event.currentTarget.contains(next)) return;
        focusPath(null, "screens");
      }}
    >
      <div className="panel">
        <h2>{t("screens.title")}</h2>
        <p className="muted">{t("screens.hint")}</p>
      </div>

      <details
        className="panel screens-section"
        open={openSections.splash}
        onToggle={(event) => {
          const open = event.currentTarget.open;
          setOpenSections((value) => ({ ...value, splash: open }));
        }}
      >
        <summary>
          <SectionHeading
            title={t("screens.splash")}
            count={splash.length}
            addLabel={t("screens.addSplash")}
            onAdd={() => store.addSplashEntry()}
            sectionKey="splash"
          />
        </summary>
        {splash.length === 0 && <p className="muted">{t("screens.emptySplash")}</p>}
        {splash.map((entry, index) => {
          const base = `splash[${index}]`;
          return (
            <div key={index} {...fieldProps(base)}>
              <div className="row spread">
                <strong>#{index + 1}</strong>
                <div className="row">
                  <MoveButtons
                    index={index}
                    count={splash.length}
                    label={entry.id || `#${index + 1}`}
                    onMove={(from, to) => store.moveSplashEntry(from, to)}
                  />
                  <button
                    type="button"
                    className="small danger"
                    onClick={() => store.removeSplashEntry(index)}
                  >
                    {t("screens.remove")}
                  </button>
                </div>
              </div>
              <div className="screens-grid">
                <IdField
                  screen={current}
                  collection="splash"
                  index={index}
                  value={entry.id}
                  field={`${base}.id`}
                  issues={issues}
                  onChange={(id) => store.updateSplashEntry(index, { id })}
                />
                <label className="field">
                  {t("screens.text")}
                  <textarea
                    rows={3}
                    value={entry.text}
                    data-issue-field={`${base}.text`}
                    onChange={(event) => store.updateSplashEntry(index, { text: event.target.value })}
                  />
                  <FieldIssues issues={issues} field={`${base}.text`} />
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={entry.click_to_continue !== false}
                    onChange={(event) =>
                      store.updateSplashEntry(index, { click_to_continue: event.target.checked })
                    }
                  />
                  {t("screens.clickToContinue")}
                </label>
                <label className="field">
                  {t("screens.duration")}
                  <input
                    type="number"
                    min={0}
                    max={60000}
                    step={100}
                    value={entry.duration_ms ?? 0}
                    data-issue-field={`${base}.duration_ms`}
                    onChange={(event) =>
                      store.updateSplashEntry(index, {
                        duration_ms: Math.max(0, Number(event.target.value) || 0),
                      })
                    }
                  />
                  <span className="muted">{t("screens.durationHint")}</span>
                  <FieldIssues issues={issues} field={`${base}.duration_ms`} />
                </label>
              </div>
            </div>
          );
        })}
      </details>

      <details
        className="panel screens-section"
        open={openSections.help}
        onToggle={(event) => {
          const open = event.currentTarget.open;
          setOpenSections((value) => ({ ...value, help: open }));
        }}
      >
        <summary>
          <SectionHeading
            title={t("screens.help")}
            count={help.length}
            addLabel={t("screens.addHelp")}
            onAdd={() => store.addHelpSection()}
            sectionKey="help"
          />
        </summary>
        {help.length === 0 && <p className="muted">{t("screens.emptyHelp")}</p>}
        {help.map((tab, index) => {
          const base = `help[${index}]`;
          const rows = tab.rows ?? [];
          return (
            <div key={index} {...fieldProps(base)}>
              <div className="row spread">
                <strong>{t("screens.helpTab", { number: index + 1 })}</strong>
                <div className="row">
                  <MoveButtons
                    index={index}
                    count={help.length}
                    label={tab.title || tab.id || `#${index + 1}`}
                    onMove={(from, to) => store.moveHelpSection(from, to)}
                  />
                  <button
                    type="button"
                    className="small danger"
                    onClick={() => store.removeHelpSection(index)}
                  >
                    {t("screens.remove")}
                  </button>
                </div>
              </div>
              <div className="screens-grid">
                <IdField
                  screen={current}
                  collection="help"
                  index={index}
                  value={tab.id}
                  field={`${base}.id`}
                  issues={issues}
                  onChange={(id) => store.updateHelpSection(index, { id })}
                />
                <label className="field">
                  {t("screens.tabTitle")}
                  <input
                    value={tab.title}
                    data-issue-field={`${base}.title`}
                    onChange={(event) => store.updateHelpSection(index, { title: event.target.value })}
                  />
                  <FieldIssues issues={issues} field={`${base}.title`} />
                </label>
              </div>
              <div className="screens-rows">
                <div className="row spread">
                  <strong>{t("screens.rows")}</strong>
                  <button
                    type="button"
                    className="small"
                    onClick={() => store.addHelpRow(index)}
                  >
                    {t("screens.addRow")}
                  </button>
                </div>
                <FieldIssues issues={issues} field={`${base}.rows`} exact />
                {rows.length === 0 && <p className="muted">{t("screens.emptyRows")}</p>}
                {rows.map((row, rowIndex) => {
                  const rowBase = `${base}.rows[${rowIndex}]`;
                  return (
                    <div key={rowIndex} {...fieldProps(rowBase)}>
                      <div className="screens-row-line">
                        <MoveButtons
                          index={rowIndex}
                          count={rows.length}
                          label={`${row.keys || `#${rowIndex + 1}`}`}
                          onMove={(from, to) => store.moveHelpRow(index, from, to)}
                        />
                        <label className="field">
                          {t("screens.keys")}
                          <input
                            value={row.keys}
                            data-issue-field={`${rowBase}.keys`}
                            onChange={(event) =>
                              store.updateHelpRow(index, rowIndex, { keys: event.target.value })
                            }
                          />
                        </label>
                        <label className="field">
                          {t("screens.action")}
                          <input
                            value={row.action}
                            data-issue-field={`${rowBase}.action`}
                            onChange={(event) =>
                              store.updateHelpRow(index, rowIndex, { action: event.target.value })
                            }
                          />
                        </label>
                        <button
                          type="button"
                          className="icon danger"
                          title={t("screens.remove")}
                          aria-label={`${t("screens.remove")}: ${row.keys || rowIndex + 1}`}
                          onClick={() => store.removeHelpRow(index, rowIndex)}
                        >
                          ×
                        </button>
                      </div>
                      <FieldIssues issues={issues} field={`${rowBase}.keys`} />
                      <FieldIssues issues={issues} field={`${rowBase}.action`} />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </details>

      <details
        className="panel screens-section"
        open={openSections.credits}
        onToggle={(event) => {
          const open = event.currentTarget.open;
          setOpenSections((value) => ({ ...value, credits: open }));
        }}
      >
        <summary>
          <SectionHeading
            title={t("screens.credits")}
            count={credits.length}
            addLabel={t("screens.addCredits")}
            onAdd={() => store.addCreditPage()}
            sectionKey="credits"
          />
        </summary>
        {credits.length === 0 && <p className="muted">{t("screens.emptyCredits")}</p>}
        {credits.map((page, index) => {
          const base = `credits[${index}]`;
          const blocks = page.sections ?? [];
          return (
            <div key={index} {...fieldProps(base)}>
              <div className="row spread">
                <strong>{t("screens.creditPage", { number: index + 1 })}</strong>
                <div className="row">
                  <MoveButtons
                    index={index}
                    count={credits.length}
                    label={page.title || page.id || `#${index + 1}`}
                    onMove={(from, to) => store.moveCreditPage(from, to)}
                  />
                  <button
                    type="button"
                    className="small danger"
                    onClick={() => store.removeCreditPage(index)}
                  >
                    {t("screens.remove")}
                  </button>
                </div>
              </div>
              <div className="screens-grid">
                <IdField
                  screen={current}
                  collection="credits"
                  index={index}
                  value={page.id}
                  field={`${base}.id`}
                  issues={issues}
                  onChange={(id) => store.updateCreditPage(index, { id })}
                />
                <label className="field">
                  {t("screens.creditTitle")}
                  <input
                    value={page.title}
                    data-issue-field={`${base}.title`}
                    onChange={(event) => store.updateCreditPage(index, { title: event.target.value })}
                  />
                  <FieldIssues issues={issues} field={`${base}.title`} />
                </label>
              </div>
              <div className="screens-rows">
                <div className="row spread">
                  <strong>{t("screens.creditBlocks")}</strong>
                  <button type="button" className="small" onClick={() => store.addCreditBlock(index)}>
                    {t("screens.addBlock")}
                  </button>
                </div>
                <FieldIssues issues={issues} field={`${base}.sections`} exact />
                {blocks.length === 0 && <p className="muted">{t("screens.emptyBlocks")}</p>}
                {blocks.map((block, blockIndex) => {
                  const blockBase = `${base}.sections[${blockIndex}]`;
                  return (
                    <div key={blockIndex} {...fieldProps(blockBase)}>
                      <div className="screens-row-line">
                        <MoveButtons
                          index={blockIndex}
                          count={blocks.length}
                          label={block.heading || `#${blockIndex + 1}`}
                          onMove={(from, to) => store.moveCreditBlock(index, from, to)}
                        />
                        <label className="field">
                          {t("screens.heading")}
                          <input
                            value={block.heading}
                            data-issue-field={`${blockBase}.heading`}
                            onChange={(event) =>
                              store.updateCreditBlock(index, blockIndex, {
                                heading: event.target.value,
                              })
                            }
                          />
                        </label>
                        <button
                          type="button"
                          className="icon danger"
                          title={t("screens.remove")}
                          aria-label={`${t("screens.remove")}: ${block.heading || blockIndex + 1}`}
                          onClick={() => store.removeCreditBlock(index, blockIndex)}
                        >
                          ×
                        </button>
                      </div>
                      <label className="field">
                        {t("screens.body")}
                        <textarea
                          rows={3}
                          value={block.body}
                          data-issue-field={`${blockBase}.body`}
                          onChange={(event) =>
                            store.updateCreditBlock(index, blockIndex, { body: event.target.value })
                          }
                        />
                      </label>
                      <FieldIssues issues={issues} field={`${blockBase}.heading`} />
                      <FieldIssues issues={issues} field={`${blockBase}.body`} />
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </details>

      <details
        className="panel screens-section"
        open={openSections.jukebox}
        onToggle={(event) => {
          const open = event.currentTarget.open;
          setOpenSections((value) => ({ ...value, jukebox: open }));
        }}
      >
        <summary>
          <SectionHeading
            title={t("screens.jukebox")}
            count={tracks.length}
            addLabel={t("screens.addTrack")}
            onAdd={() => store.addJukeboxTrack()}
            sectionKey="jukebox"
          />
        </summary>
        {tracks.length === 0 && <p className="muted">{t("screens.emptyJukebox")}</p>}
        {tracks.map((track, index) => {
          const base = `jukebox.tracks[${index}]`;
          return (
            <div key={index} {...fieldProps(base)}>
              <div className="row spread">
                <strong>{t("screens.track", { number: index + 1 })}</strong>
                <div className="row">
                  <MoveButtons
                    index={index}
                    count={tracks.length}
                    label={track.title || track.id || `#${index + 1}`}
                    onMove={(from, to) => store.moveJukeboxTrack(from, to)}
                  />
                  <button
                    type="button"
                    className="small danger"
                    onClick={() => store.removeJukeboxTrack(index)}
                  >
                    {t("screens.remove")}
                  </button>
                </div>
              </div>
              <div className="screens-grid">
                <IdField
                  screen={current}
                  collection="jukebox"
                  index={index}
                  value={track.id}
                  field={`${base}.id`}
                  issues={issues}
                  onChange={(id) => store.updateJukeboxTrack(index, { id })}
                />
                <label className="field">
                  {t("screens.trackTitle")}
                  <input
                    value={track.title}
                    data-issue-field={`${base}.title`}
                    onChange={(event) =>
                      store.updateJukeboxTrack(index, { title: event.target.value })
                    }
                  />
                  <FieldIssues issues={issues} field={`${base}.title`} />
                </label>
                <div className="field">
                  <AssetPicker
                    label={t("screens.asset")}
                    kind="audio"
                    assets={assets}
                    value={track.asset || null}
                    field={`${base}.asset`}
                    onChange={(path) => store.updateJukeboxTrack(index, { asset: path ?? "" })}
                  />
                  <TrackAudioPreview asset={track.asset} />
                  <FieldIssues issues={issues} field={`${base}.asset`} />
                </div>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={Boolean(track.loop)}
                    onChange={(event) =>
                      store.updateJukeboxTrack(index, { loop: event.target.checked })
                    }
                  />
                  {t("screens.loop")}
                </label>
                <label className="field">
                  {t("screens.requiresAchievement")}
                  <select
                    value={track.requires_achievement ?? ""}
                    data-issue-field={`${base}.requires_achievement`}
                    onChange={(event) =>
                      store.updateJukeboxTrack(index, {
                        requires_achievement: event.target.value || null,
                      })
                    }
                  >
                    <option value="">{t("screens.none")}</option>
                    {achievements.map((achievement) => (
                      <option key={achievement.id} value={achievement.id}>
                        {achievement.title || achievement.id}
                      </option>
                    ))}
                  </select>
                  <FieldIssues issues={issues} field={`${base}.requires_achievement`} />
                </label>
              </div>
            </div>
          );
        })}
      </details>

      <details
        className="panel screens-section"
        open={openSections.achievements}
        onToggle={(event) => {
          const open = event.currentTarget.open;
          setOpenSections((value) => ({ ...value, achievements: open }));
        }}
      >
        <summary>
          <SectionHeading
            title={t("screens.achievements")}
            count={achievements.length}
            addLabel={t("screens.addAchievement")}
            onAdd={() => store.addAchievement()}
            sectionKey="achievements"
          />
        </summary>
        {achievements.length === 0 && <p className="muted">{t("screens.emptyAchievements")}</p>}
        {achievements.map((achievement, index) => {
          const base = `achievements[${index}]`;
          return (
            <div key={index} {...fieldProps(base)}>
              <div className="row spread">
                <strong>{t("screens.achievement", { number: index + 1 })}</strong>
                <div className="row">
                  <MoveButtons
                    index={index}
                    count={achievements.length}
                    label={achievement.title || achievement.id || `#${index + 1}`}
                    onMove={(from, to) => store.moveAchievement(from, to)}
                  />
                  <button
                    type="button"
                    className="small danger"
                    onClick={async () => {
                      const references = achievementReferenceCount(current, achievement.id);
                      if (
                        references > 0 &&
                        !(await askConfirm({
                          title: t("screens.deleteAchievementConfirm", { name: achievement.title || achievement.id }),
                          message: tp("screens.deleteAchievementRefs", references),
                          action: t("screens.deleteAchievementAction"),
                          danger: true,
                        }))
                      ) {
                        return;
                      }
                      store.removeAchievement(index);
                    }}
                  >
                    {t("screens.remove")}
                  </button>
                </div>
              </div>
              {achievementReferenceCount(current, achievement.id) > 0 && (
                <p className="muted screens-ref-hint">
                  {tp("screens.deleteAchievementRefs", achievementReferenceCount(current, achievement.id))}
                </p>
              )}
              <div className="screens-grid">
                <AchievementIdField
                  screen={current}
                  index={index}
                  value={achievement.id}
                  field={`${base}.id`}
                  issues={issues}
                />
                <label className="field">
                  {t("screens.achTitle")}
                  <input
                    value={achievement.title}
                    data-issue-field={`${base}.title`}
                    onChange={(event) =>
                      store.updateAchievement(index, { title: event.target.value })
                    }
                  />
                  <FieldIssues issues={issues} field={`${base}.title`} />
                </label>
                <label className="field">
                  {t("screens.description")}
                  <textarea
                    rows={2}
                    value={achievement.description ?? ""}
                    data-issue-field={`${base}.description`}
                    onChange={(event) =>
                      store.updateAchievement(index, { description: event.target.value })
                    }
                  />
                  <FieldIssues issues={issues} field={`${base}.description`} />
                </label>
                <label className="checkbox">
                  <input
                    type="checkbox"
                    checked={Boolean(achievement.hidden)}
                    onChange={(event) =>
                      store.updateAchievement(index, { hidden: event.target.checked })
                    }
                  />
                  {t("screens.hidden")}
                </label>
                <div className="field">
                  <AssetPicker
                    label={t("screens.icon")}
                    kind="image"
                    assets={assets}
                    value={achievement.icon ?? null}
                    field={`${base}.icon`}
                    allowEmpty
                    onChange={(path) => store.updateAchievement(index, { icon: path })}
                  />
                  <FieldIssues issues={issues} field={`${base}.icon`} />
                </div>
              </div>
              <div className="field">
                <strong>{t("screens.condition")}</strong>
                <ConditionsEditor
                  variables={variables}
                  condition={achievement.condition}
                  fieldPrefix={`${base}.condition`}
                  onChange={(condition) => store.updateAchievement(index, { condition })}
                />
                <FieldIssues issues={issues} field={`${base}.condition`} />
              </div>
            </div>
          );
        })}
      </details>

      <details
        className="panel screens-section"
        open={openSections.extras}
        onToggle={(event) => {
          const open = event.currentTarget.open;
          setOpenSections((value) => ({ ...value, extras: open }));
        }}
      >
        <summary>
          <h3>{t("screens.extrasOrder")}</h3>
        </summary>
        <p className="muted">{t("screens.extrasHint")}</p>
        <FieldIssues issues={issues} field="extras_order" />
        <div data-screens-field="extras_order" className="screens-extras-order">
          {extras.map((item: ExtraCollection, index) => (
            <div key={item} className="screens-extra-row">
              <strong>{t(`screens.extra.${item}` as Parameters<typeof t>[0])}</strong>
              <span className="muted">
                {item === "jukebox"
                  ? t("screens.extraCount", { count: tracks.length })
                  : item === "achievements"
                    ? t("screens.extraCount", { count: achievements.length })
                    : t("screens.extraCount", { count: credits.length })}
              </span>
              <MoveButtons
                index={index}
                count={extras.length}
                label={t(`screens.extra.${item}` as Parameters<typeof t>[0])}
                onMove={(from, to) => store.moveExtrasOrder(from, to)}
              />
            </div>
          ))}
        </div>
        {!hasExtrasContent && <p className="muted">{t("screens.emptyExtras")}</p>}
      </details>
    </div>
  );
}
