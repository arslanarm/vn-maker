import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AssetEntry, AssetSource } from "../api/types";
import { filterAssets, type PickerKind } from "../assets/filter";
import {
  AUDIO_UNAVAILABLE,
  loadAudioSupport,
  startAudioPreview,
  type AudioPreviewStatus,
} from "../assets/audio";
import { invalidateAllPreviews, invalidatePreview, previewFor } from "../assets/preview";
import { pickerNames } from "../project/assetNames";
import { t } from "../i18n";
import { errorMessage } from "../errors";
import { useEditor } from "../store";
import { AnimatedImage } from "./AnimatedImage";

function PicturePlaceholder({
  label,
  innerRef,
}: {
  label: string;
  innerRef?: React.Ref<HTMLSpanElement>;
}) {
  return (
    <span
      ref={innerRef}
      className="asset-thumb kind asset-thumb-missing"
      role="img"
      aria-label={label}
      data-testid="asset-image-placeholder"
    >
      <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <rect x="3" y="4" width="18" height="16" rx="2" fill="none" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="8.5" cy="9.5" r="1.5" fill="currentColor" />
        <path d="M4 17l5-5 3.5 3.5L15 13l5 5" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

export function AssetThumb({ asset, lazy = false }: { asset: AssetEntry; lazy?: boolean }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [visible, setVisible] = useState(!lazy);
  const [version, setVersion] = useState(0);
  const image = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const refresh = () => {
      invalidatePreview(asset.path);
      setVersion((current) => current + 1);
    };
    window.addEventListener("vn-assets-changed", refresh);
    return () => window.removeEventListener("vn-assets-changed", refresh);
  }, [asset.path]);

  useEffect(() => {
    if (!lazy || visible) return;
    const element = image.current;
    if (!element) return;
    if (typeof IntersectionObserver === "undefined") {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisible(true);
          observer.disconnect();
        }
      },
      { rootMargin: "200px" },
    );
    observer.observe(element);
    return () => observer.disconnect();
  }, [lazy, visible]);

  useEffect(() => {
    if (!visible) return;
    let alive = true;
    setFailed(false);
    void previewFor(asset.path).then((value) => {
      if (alive) {
        setUrl(value);
        setFailed(!value);
      }
    });
    return () => {
      alive = false;
    };
  }, [visible, asset.path, version]);

  if (asset.kind === "audio") return <span className="asset-thumb kind">♪</span>;
  if (!url && !failed) {
    return (
      <span
        ref={(element) => {
          image.current = element;
        }}
        className="asset-thumb kind asset-thumb-loading"
        aria-hidden="true"
      />
    );
  }
  if (!url || failed) {
    return (
      <PicturePlaceholder
        label={t("assetPicker.missingImage")}
        innerRef={(element) => {
          image.current = element;
        }}
      />
    );
  }
  return (
    <img
      ref={(element) => {
        image.current = element;
      }}
      className="asset-thumb"
      src={url}
      alt=""
      loading="lazy"
      onError={() => setFailed(true)}
    />
  );
}

export function AssetPreview({ path }: { path: string | null }) {
  const [url, setUrl] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  const [audioStatus, setAudioStatus] = useState<AudioPreviewStatus | null>(null);
  const stopAudio = useRef<(() => void) | null>(null);
  const audioToken = useRef(0);
  useEffect(() => {
    const refresh = () => {
      if (path) invalidatePreview(path);
      setVersion((current) => current + 1);
    };
    window.addEventListener("vn-assets-changed", refresh);
    return () => window.removeEventListener("vn-assets-changed", refresh);
  }, [path]);
  const audio = path ? /\.(ogg|mp3|wav)$/i.test(path) : false;
  useEffect(() => {
    let alive = true;
    if (!path || audio) {
      // Audio preview URLs are fetched only after an explicit Play.
      setUrl(null);
      return;
    }
    void previewFor(path).then((value) => {
      if (alive) setUrl(value);
    });
    return () => {
      alive = false;
    };
  }, [path, version, audio]);
  useEffect(() => {
    audioToken.current += 1;
    stopAudio.current?.();
    stopAudio.current = null;
    setAudioStatus(null);
  }, [path]);

  useEffect(() => () => stopAudio.current?.(), []);

  if (!path) return <span className="muted">{t("common.none")}</span>;
  if (audio) {
    return (
      <>
        <button
          type="button"
          className="small"
          onClick={() => {
            const token = (audioToken.current += 1);
            void Promise.all([
              previewFor(path),
              loadAudioSupport(useEditor.getState().api),
            ]).then(([url, support]) => {
              if (!url || token !== audioToken.current) return;
              stopAudio.current?.();
              stopAudio.current = startAudioPreview(url, {
                available: support.available,
                unavailableMessage: !support.reason || support.reason === AUDIO_UNAVAILABLE ? t("audio.unavailable") : support.reason,
                onStatus: setAudioStatus,
              });
            });
          }}
        >
          ▶ {t("assets.play")}
        </button>
        {audioStatus?.state === "unavailable" && (
          <p className="error" role="alert">
            {audioStatus.message}
          </p>
        )}
      </>
    );
  }
  if (!url) return <span className="muted">{t("common.loadingPreview")}</span>;
  return <img className="asset-preview-image" src={url} alt="" />;
}

export function assetFileName(path: string | null): string {
  if (!path) return t("common.none");
  return path.split("/").pop() ?? path;
}

function pickerKindLabel(kind: PickerKind): string {
  return t(kind === "image" ? "assets.kind.image" : kind === "audio" ? "assets.kind.audio" : "assets.kind.font");
}

export function AssetPicker({
  label,
  kind,
  assets,
  value,
  field,
  onChange,
  allowEmpty = false,
  emptyLabel,
  hideLabel = false,
  trigger,
}: {
  label: string;
  kind: PickerKind;
  assets: AssetEntry[];
  value: string | null;
  field?: string;
  onChange: (path: string | null) => void;
  allowEmpty?: boolean;
  /** What an empty field says; "None" without it. */
  emptyLabel?: string;
  hideLabel?: boolean;
  /** Shown instead of the field. The dialog then closes once a file is imported. */
  trigger?: (open: () => void) => ReactNode;
}) {
  const infoMock = useEditor((state) => state.infoMock);
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const [folder, setFolder] = useState("");
  const [folderOpen, setFolderOpen] = useState(false);
  const folderRef = useRef<HTMLDivElement>(null);
  const [selected, setSelected] = useState<string | null>(value);
  const [error, setError] = useState<string | null>(null);
  const [importing, setImporting] = useState(false);
  const [previewInfo, setPreviewInfo] = useState<{ width?: number; height?: number }>({});
  const [audioStatus, setAudioStatus] = useState<AudioPreviewStatus | null>(null);
  const stopAudio = useRef<(() => void) | null>(null);
  const audioToken = useRef(0);
  const dialog = useRef<HTMLDivElement>(null);
  useEffect(() => () => stopAudio.current?.(), []);
  const search = useRef<HTMLInputElement>(null);
  const fileInput = useRef<HTMLInputElement>(null);

  const folders = useMemo(
    () => [...new Set(assets.filter((asset) => asset.kind === kind).map((asset) => asset.path.split("/").slice(0, -1).join("/")))].sort(),
    [assets, kind],
  );
  const visible = filterAssets(assets, kind, query, folder);
  const names = useMemo(() => pickerNames(assets.map((asset) => asset.path)), [assets]);
  const nameOf = (path: string) => names.get(path) ?? assetFileName(path);

  useEffect(() => {
    if (!open) {
      audioToken.current += 1;
      stopAudio.current?.();
      stopAudio.current = null;
      setAudioStatus(null);
      return;
    }
    setSelected(value);
    setQuery("");
    setFolder("");
    setFolderOpen(false);
    setError(null);
    const frame = requestAnimationFrame(() => search.current?.focus());
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        return;
      }
      if (event.key !== "Tab") return;
      const nodes = dialog.current?.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex="0"]',
      );
      if (!nodes || nodes.length === 0) return;
      const first = nodes[0];
      const last = nodes[nodes.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("keydown", onKey);
    };
  }, [open, value]);


  useEffect(() => {
    if (!folderOpen) return;
    const onPointer = (event: PointerEvent) => {
      if (!folderRef.current?.contains(event.target as Node)) setFolderOpen(false);
    };
    window.addEventListener("pointerdown", onPointer, true);
    return () => window.removeEventListener("pointerdown", onPointer, true);
  }, [folderOpen]);

  useEffect(() => {
    let alive = true;
    setPreviewInfo({});
    if (!selected || kind === "audio") return;
    void previewFor(selected).then((url) => {
      if (!alive || !url) return;
      const image = new Image();
      image.onload = () => {
        if (alive) setPreviewInfo({ width: image.naturalWidth, height: image.naturalHeight });
      };
      image.src = url;
    });
    return () => {
      alive = false;
    };
  }, [selected, kind]);

  async function importAssets(sources: AssetSource[]) {
    setImporting(true);
    setError(null);
    try {
      const report = await useEditor.getState().api.assetsImport({ kind, sources });
      invalidateAllPreviews();
      window.dispatchEvent(new Event("vn-assets-changed"));
      if (report.errors.length > 0) {
        setError(report.errors.map((item) => errorMessage(item)).join(" "));
      }
      const current = useEditor.getState().snapshot;
      if (current) {
        const nextAssets = await useEditor.getState().api.assetsList();
        useEditor.setState({ snapshot: { ...current, assets: nextAssets } });
      }
      if (report.imported.length > 0) {
        setSelected(report.imported[0]);
        if (trigger) choose(report.imported[0]);
        else onChange(report.imported[0]);
      }
    } catch (cause) {
      setError(errorMessage(cause));
    } finally {
      setImporting(false);
    }
  }

  async function importSources(): Promise<AssetSource[]> {
    if (!infoMock) {
      const paths = await useEditor.getState().api.pickImportFiles(kind);
      return paths.map((path) => ({ kind: "path" as const, path }));
    }
    return new Promise((resolve) => {
      const input = fileInput.current;
      if (!input) return resolve([]);
      input.onchange = async () => {
        const files = Array.from(input.files ?? []);
        resolve(
          await Promise.all(
            files.map(async (file) => ({
              kind: "bytes" as const,
              name: file.name,
              bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
            })),
          ),
        );
      };
      input.click();
    });
  }

  async function startImport() {
    if (infoMock) {
      const sources = await importSources();
      if (sources.length > 0) await importAssets(sources);
      return;
    }
    const sources = await importSources();
    if (sources.length > 0) await importAssets(sources);
  }

  function choose(path: string | null) {
    onChange(path);
    setOpen(false);
  }

  return (
    <>
      {trigger ? trigger(() => setOpen(true)) : (
      <label className={`asset-picker-field${hideLabel ? " compact" : ""}`} data-issue-field={field}>
        {!hideLabel && <span>{label}</span>}
        <div className="asset-picker-value" title={value ? assetFileName(value) : undefined}>
          {value && kind === "image" && <AssetThumb asset={{ path: value, kind, bytes: 0 }} />}
          {value && kind === "audio" && <span className="asset-thumb kind">♪</span>}
          <span className="asset-name">{value ? nameOf(value) : emptyLabel ?? t("common.none")}</span>
          <button
            type="button"
            className="small"
            aria-label={t("assetPicker.chooseLabel", { label })}
            onClick={() => setOpen(true)}
          >
            {t("assetPicker.choose")}
          </button>
          {allowEmpty && value && (
            <button
              type="button"
              className="icon"
              title={t("common.clear")}
              aria-label={t("assetPicker.clear", { label })}
              onClick={() => choose(null)}
            >
              ×
            </button>
          )}
        </div>
      </label>
      )}

      {open && (
        <div
          className="asset-modal"
          role="dialog"
          aria-modal="true"
          aria-label={t("assetPicker.chooseKind", { kind: pickerKindLabel(kind) })}
        >
          <div className="panel asset-modal-panel" ref={dialog}>
            <div className="row spread">
              <h2>{t("assetPicker.chooseKind", { kind: pickerKindLabel(kind) })}</h2>
              <button className="icon" aria-label={t("assetPicker.close")} onClick={() => setOpen(false)}>
                ×
              </button>
            </div>
            <div className="row">
              <input
                ref={search}
                type="search"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder={t("assetPicker.search")}
                aria-label={t("assetPicker.search")}
              />
              <div className="asset-folder-filter" ref={folderRef}>
                <button
                  type="button"
                  className="small"
                  aria-label={t("assetPicker.filterFolder")}
                  aria-haspopup="listbox"
                  aria-expanded={folderOpen}
                  onClick={() => setFolderOpen((open) => !open)}
                >
                  {folder ? folder.split("/").pop() || folder : t("assetPicker.allFolders")} ▾
                </button>
                {folderOpen && (
                  <div className="asset-folder-menu" role="listbox" aria-label={t("assetPicker.filterFolder")}>
                    <button type="button" role="option" aria-selected={folder === ""} onClick={() => { setFolder(""); setFolderOpen(false); }}>
                      {t("assetPicker.allFolders")}
                    </button>
                    {folders.map((item) => (
                      <button key={item} type="button" role="option" aria-selected={folder === item} title={item} onClick={() => { setFolder(item); setFolderOpen(false); }}>
                        {item.split("/").pop() || item}
                      </button>
                    ))}
                  </div>
                )}
              </div>
              <button type="button" className="small" disabled={importing} onClick={() => void startImport()}>
                {importing ? t("assetPicker.importing") : t("assetPicker.import")}
              </button>
              <input ref={fileInput} type="file" accept={kind === "image" ? "image/*" : "audio/*"} multiple hidden />
            </div>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="asset-modal-body">
              <div className="asset-modal-list">
                {visible.length === 0 ? (
                  <p className="muted">{t("assetPicker.noMatch")}</p>
                ) : kind === "image" ? (
                  <div
                    className="asset-picker-grid"
                    role="listbox"
                    aria-label={t("assetPicker.chooseKind", { kind: pickerKindLabel(kind) })}
                    onKeyDown={(event) => {
                      if (!["ArrowRight", "ArrowLeft", "ArrowUp", "ArrowDown"].includes(event.key)) return;
                      const buttons = Array.from(
                        event.currentTarget.querySelectorAll<HTMLButtonElement>(".asset-picker-tile"),
                      );
                      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
                      if (index < 0) return;
                      event.preventDefault();
                      if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                        const delta = event.key === "ArrowRight" ? 1 : -1;
                        buttons[Math.max(0, Math.min(buttons.length - 1, index + delta))]?.focus();
                      } else {
                        const rows = [...new Set(buttons.map((button) => button.offsetTop))];
                        const row = rows.indexOf(buttons[index].offsetTop);
                        const nextRow = row + (event.key === "ArrowDown" ? 1 : -1);
                        const first = buttons.find(
                          (button) => button.offsetTop === rows[nextRow],
                        );
                        first?.focus();
                      }
                    }}
                  >
                    {visible.map((asset) => (
                      <button
                        key={asset.path}
                        type="button"
                        role="option"
                        aria-selected={selected === asset.path}
                        title={assetFileName(asset.path)}
                        className={`asset-picker-tile${selected === asset.path ? " selected" : ""}`}
                        onClick={() => setSelected(asset.path)}
                        onDoubleClick={() => choose(asset.path)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter") choose(asset.path);
                        }}
                      >
                        {asset.kind === "animation" ? <AnimatedImage asset={asset.path} className="asset-thumb" /> : <AssetThumb asset={asset} lazy />}
                        <span>{nameOf(asset.path)}</span>
                      </button>
                    ))}
                  </div>
                ) : (
                  <ul className="asset-audio-list">
                    {visible.map((asset) => (
                      <li key={asset.path} className={selected === asset.path ? "selected" : ""}>
                        <button type="button" className="small" onClick={() => setSelected(asset.path)} onDoubleClick={() => choose(asset.path)}>
                          {nameOf(asset.path)}
                        </button>
                        <button
                          type="button"
                          className="icon"
                          title={t("assetPicker.play")}
                          onClick={(event) => {
                            event.stopPropagation();
                            setSelected(asset.path);
                            const token = (audioToken.current += 1);
                            stopAudio.current?.();
                            stopAudio.current = null;
                            setAudioStatus(null);
                            void Promise.all([
                              previewFor(asset.path),
                              loadAudioSupport(useEditor.getState().api),
                            ]).then(([url, support]) => {
                              if (!url || token !== audioToken.current) return;
                              stopAudio.current = startAudioPreview(url, {
                                available: support.available,
                                unavailableMessage: !support.reason || support.reason === AUDIO_UNAVAILABLE ? t("audio.unavailable") : support.reason,
                                onStatus: setAudioStatus,
                              });
                            });
                          }}
                        >
                          ▶
                        </button>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <aside className="asset-modal-preview">
                <h3>{t("assetPicker.preview")}</h3>
                <div className={kind === "image" ? "asset-modal-picture" : undefined}>
                  <AssetPreview path={selected} />
                </div>
                {audioStatus?.state === "unavailable" && (
                  <p className="error" role="alert">
                    {audioStatus.message}
                  </p>
                )}
                <p className="muted asset-modal-name">
                  <span title={selected ?? undefined}>{selected ? nameOf(selected) : t("assetPicker.selectAsset")}</span>
                  {previewInfo.width ? ` · ${previewInfo.width}×${previewInfo.height}` : ""}
                </p>
                <div className="row">
                  <button
                    type="button"
                    className="primary"
                    disabled={!selected}
                    onClick={() => choose(selected)}
                  >
                    {t("assetPicker.useSelected")}
                  </button>
                  <button type="button" onClick={() => setOpen(false)}>
                    {t("common.close")}
                  </button>
                </div>
              </aside>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
