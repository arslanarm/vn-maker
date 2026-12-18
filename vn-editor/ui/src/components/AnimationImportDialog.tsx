import { useEffect, useMemo, useRef, useState } from "react";
import type { AnimationImportResult, AssetSource } from "../api/types";
import { animationImportError, readImageBytes } from "../assets/animation";
import { errorMessage, errorPresentation } from "../errors";
import { t } from "../i18n";
import { issueText } from "../problems/translate";
import { useEditor } from "../store";
import { ErrorNotice } from "./ErrorNotice";
import { DetailsFold } from "./DetailsFold";
import { presentIssue } from "../problems/present";
import { getLocale } from "../i18n";
import { useI18n } from "../I18nProvider";
import { slugify } from "../project/slug";

interface FileInfo {
  file: File;
  bytes: number[];
  width: number;
  height: number;
  frameCount: number;
}

export function AnimationImportDialog({
  onClose,
  onImported,
  suggestLoop = false,
}: {
  onClose: () => void;
  onImported: (result: AnimationImportResult) => void;
  suggestLoop?: boolean;
}) {
  useI18n();
  const api = useEditor((state) => state.api);
  const [kind, setKind] = useState<"file" | "sequence">("file");
  const [files, setFiles] = useState<FileInfo[]>([]);
  const [name, setName] = useState("");
  const [fps, setFps] = useState(12);
  const [mode, setMode] = useState<"loop" | "once" | "ping_pong">(suggestLoop ? "loop" : "once");
  const [loopStart, setLoopStart] = useState(0);
  const [restFrame, setRestFrame] = useState("");
  const [scale, setScale] = useState(1);
  const [delaysEnabled, setDelaysEnabled] = useState(false);
  const [delays, setDelays] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  // Form checks keep the i18n key, not the text, so they re-render on en↔ru.
  const [formError, setFormError] = useState<Parameters<typeof t>[0] | null>(null);
  const [issues, setIssues] = useState<Awaited<ReturnType<typeof api.animationImport>>["issues"]>([]);
  const [previewIndex, setPreviewIndex] = useState(0);
  const [playing, setPlaying] = useState(true);
  const previewUrls = useRef<string[]>([]);
  const [urls, setUrls] = useState<string[]>([]);

  useEffect(() => {
    previewUrls.current.forEach((url) => URL.revokeObjectURL(url));
    const next = files.map((item) => URL.createObjectURL(new Blob([new Uint8Array(item.bytes)])));
    previewUrls.current = next;
    setUrls(next);
    return () => {
      next.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [files]);

  useEffect(() => {
    if (!playing || urls.length <= 1) return;
    const delay = delaysEnabled && delays[previewIndex] ? delays[previewIndex] : Math.max(10, Math.round(1000 / Math.max(1, fps)));
    const timer = window.setTimeout(() => setPreviewIndex((index) => (index + 1) % urls.length), delay);
    return () => window.clearTimeout(timer);
  }, [playing, urls, previewIndex, delaysEnabled, delays, fps]);

  async function chooseFiles(list: File[]) {
    setError(null);
    setFormError(null);
    setIssues([]);
    const infos: FileInfo[] = [];
    const nextDelays: number[] = [];
    try {
      for (const file of list) {
        const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
        if (["mp4", "webm", "avi", "mov"].includes(ext)) {
          throw animationImportError("asset.import.video_unsupported", file.name, `video file (.${ext}) is not an animation source`);
        }
        if (kind === "file" && !["gif", "png", "apng", "webp"].includes(ext)) {
          throw animationImportError("asset.import.unsupported_source", file.name, `.${ext} is not GIF/APNG/WebP/PNG`);
        }
        if (kind === "sequence" && !["png", "webp"].includes(ext)) {
          throw animationImportError("asset.import.bad_frame", file.name, `.${ext} sequence frame is not PNG/WebP`);
        }
        const bytes = Array.from(new Uint8Array(await file.arrayBuffer()));
        const info = await readImageBytes(bytes, file.name);
        if (infos[0] && (infos[0].width !== info.width || infos[0].height !== info.height)) {
          throw animationImportError(
            "asset.import.mixed_frames",
            file.name,
            `${info.width}x${info.height} differs from the first frame ${infos[0].width}x${infos[0].height}`,
          );
        }
        infos.push({ file, bytes, width: info.width, height: info.height, frameCount: info.frameCount });
        nextDelays.push(Math.max(10, Math.round(1000 / Math.max(1, fps))));
      }
      if (kind === "file" && list.length > 1) infos.splice(1);
      const chosen = kind === "file" ? infos.slice(0, 1) : infos;
      setFiles(chosen);
      setDelays(nextDelays.slice(0, chosen.length));
      setPreviewIndex(0);
      if (!name && chosen[0]) setName(slugify(chosen[0].file.name.replace(/\.[^.]+$/, ""), "animation"));
      if (kind === "file" && chosen[0]) {
        const first = chosen[0];
        if (first.frameCount > 1) {
          // Animated file frame count from ImageDecoder; delay default from fps.
          setDelays(Array.from({ length: first.frameCount }, () => Math.max(10, Math.round(1000 / Math.max(1, fps)))));
        }
      }
    } catch (cause) {
      setError(cause);
      setFiles([]);
    }
  }

  const frameCount = kind === "file" ? files[0]?.frameCount ?? files.length : files.length;
  const dims = files[0] ? [files[0].width, files[0].height] as [number, number] : null;
  const scaledW = dims ? Math.max(1, Math.floor(dims[0] * scale)) : 0;
  const scaledH = dims ? Math.max(1, Math.floor(dims[1] * scale)) : 0;
  const memoryMb = (scaledW * scaledH * Math.max(1, frameCount) * 4) / (1024 * 1024);
  const logicalName = slugify(name, "animation");
  const previewUrl = urls[previewIndex % Math.max(1, urls.length)] ?? null;

  function moveFrame(index: number, delta: number) {
    const next = index + delta;
    if (next < 0 || next >= files.length) return;
    const copy = files.slice();
    const [item] = copy.splice(index, 1);
    copy.splice(next, 0, item);
    setFiles(copy);
    if (delaysEnabled) {
      const d = delays.slice();
      const [value] = d.splice(index, 1);
      d.splice(next, 0, value ?? 80);
      setDelays(d);
    }
  }

  async function submit() {
    setError(null);
    setFormError(null);
    setIssues([]);
    if (!logicalName) {
      setFormError("animation.nameNeeded");
      return;
    }
    if (files.length === 0 || (kind === "file" && files.length !== 1)) {
      setFormError("animation.sourceNeeded");
      return;
    }
    if (kind === "file" && files[0].frameCount > 1 && delaysEnabled && delays.length !== files[0].frameCount) {
      setFormError("animation.delayCount");
      return;
    }
    setBusy(true);
    try {
      const sources: AssetSource[] = files.map((item) => ({
        kind: "bytes",
        name: item.file.name,
        bytes: item.bytes,
      }));
      const frameDims: [number, number][] = Array.from({ length: Math.max(1, frameCount) }, () => dims ?? [1, 1]);
      const result = await api.animationImport({
        name: logicalName,
        kind,
        sources,
        fps,
        delays_ms: delaysEnabled ? delays.slice(0, frameCount) : null,
        mode,
        loop_start: loopStart,
        rest_frame: restFrame === "" ? null : Number(restFrame),
        scale,
        frame_dims: frameDims,
        frame_count: frameCount,
      });
      if (result.issues.some((issue) => issue.severity === "error")) {
        setIssues(result.issues);
        setFormError("animation.invalid");
        return;
      }
      onImported(result);
    } catch (cause) {
      setError(cause);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="modal" role="dialog" aria-label={t("animation.importTitle")}>
      <div className="panel form animation-import">
        <h2>{t("animation.importTitle")}</h2>
        {suggestLoop && <p className="muted">{t("animation.talkLoopHint")}</p>}
        <label>
          {t("animation.kind")}
          <select value={kind} onChange={(event) => { setKind(event.target.value as "file" | "sequence"); setFiles([]); }}>
            <option value="file">{t("animation.kindFile")}</option>
            <option value="sequence">{t("animation.kindSequence")}</option>
          </select>
        </label>
        <label>
          {t("animation.files")}
          <input
            type="file"
            multiple={kind === "sequence"}
            accept={kind === "file" ? ".gif,.png,.apng,.webp,image/gif,image/png,image/webp" : ".png,.webp,image/png,image/webp"}
            onChange={(event) => void chooseFiles(Array.from(event.target.files ?? []))}
          />
        </label>
        {previewUrl && (
          <div className="animation-preview">
            <img src={previewUrl} alt="" data-testid="animation-import-preview" />
            <div className="row">
              <button type="button" className="small" onClick={() => setPlaying((value) => !value)}>
                {playing ? t("animation.pause") : t("animation.play")}
              </button>
              <span className="muted">{t("animation.previewFrame", { index: previewIndex + 1, count: frameCount })}</span>
            </div>
          </div>
        )}
        {files.length > 0 && (
          <div className="animation-frames">
            <strong>{t("animation.frames")}</strong>
            {files.map((item, index) => (
              <div className="row animation-frame-row" key={`${item.file.name}-${index}`}>
                <span>{(kind === "file" ? 1 : index + 1)}. {item.file.name}</span>
                <span className="muted">{item.width}×{item.height}</span>
                {kind === "sequence" && (
                  <>
                    <button type="button" className="small" aria-label={t("animation.moveUpFrame", { number: index + 1 })} disabled={index === 0} onClick={() => moveFrame(index, -1)}>↑</button>
                    <button type="button" className="small" aria-label={t("animation.moveDownFrame", { number: index + 1 })} disabled={index === files.length - 1} onClick={() => moveFrame(index, 1)}>↓</button>
                  </>
                )}
                {delaysEnabled && (
                  <input
                    type="number"
                    min={10}
                    max={10000}
                    step={10}
                    aria-label={t("animation.delayFor", { number: index + 1 })}
                    value={delays[index] ?? 80}
                    onChange={(event) => {
                      const next = delays.slice();
                      next[index] = Math.max(10, Math.min(10000, Number(event.target.value) || 10));
                      setDelays(next);
                    }}
                  />
                )}
              </div>
            ))}
          </div>
        )}
        <label>
          {t("animation.name")}
          <input value={name} onChange={(event) => setName(event.target.value)} aria-label={t("animation.name")} />
        </label>
        <p className="muted">{t("animation.logicalPath", { path: `assets/images/${logicalName || "name"}.anim.json` })}</p>
        <div className="row">
          <label>
            {t("animation.fps")}
            <input type="number" min={1} max={60} value={fps} onChange={(event) => setFps(Math.max(1, Math.min(60, Number(event.target.value) || 12)))} />
          </label>
          <label>
            {t("animation.mode")}
            <select value={mode} onChange={(event) => setMode(event.target.value as typeof mode)}>
              <option value="once">{t("animation.modeOnce")}</option>
              <option value="loop">{t("animation.modeLoop")}</option>
              <option value="ping_pong">{t("animation.modePingPong")}</option>
            </select>
          </label>
        </div>
        <label className="checkbox">
          <input type="checkbox" checked={delaysEnabled} onChange={(event) => {
            setDelaysEnabled(event.target.checked);
            if (event.target.checked && delays.length === 0) {
              setDelays(Array.from({ length: Math.max(1, frameCount) }, () => Math.max(10, Math.round(1000 / Math.max(1, fps)))));
            }
          }} />
          {t("animation.overrideDelays")}
        </label>
        <div className="row">
          <label>
            {t("animation.loopStart")}
            <input type="number" min={0} max={Math.max(0, frameCount - 1)} value={loopStart} onChange={(event) => setLoopStart(Math.max(0, Math.trunc(Number(event.target.value) || 0)))} />
          </label>
          <label>
            {t("animation.restFrame")}
            <input type="number" min={0} max={Math.max(0, frameCount - 1)} value={restFrame} onChange={(event) => setRestFrame(event.target.value)} />
          </label>
        </div>
        <label>
          {t("animation.scale")}: {scale.toFixed(2)}
          <div className="row">
            <input type="range" min={0.25} max={1} step={0.05} value={scale} onChange={(event) => setScale(Number(event.target.value))} />
            <input type="number" min={0.25} max={1} step={0.05} value={scale} onChange={(event) => setScale(Math.max(0.25, Math.min(1, Number(event.target.value) || 1)))} />
          </div>
        </label>
        {dims && (
          <p className="muted" data-testid="animation-estimate">
            {t("animation.estimate", { frames: frameCount, width: scaledW, height: scaledH, mb: memoryMb.toFixed(1) })}
          </p>
        )}
        <p className="warning-text">{t("animation.fullscreenWarning")}</p>
        <ErrorNotice error={formError ? t(formError) : error} testId="animation-import-error" className="error stacked-error" />
        {issues.length > 0 && (
          <ul className="rich-problems" role="alert">
            {issues.map((issue, index) => <li key={index}>{issueText(issue)}<DetailsFold details={presentIssue(issue, getLocale()).details} className="inline-details" /></li>)}
          </ul>
        )}
        <div className="row">
          <button className="primary" disabled={busy} onClick={() => void submit()}>{t("animation.importButton")}</button>
          <button onClick={onClose}>{t("common.close")}</button>
        </div>
      </div>
    </div>
  );
}
