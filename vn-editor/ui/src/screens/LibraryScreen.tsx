import { useEffect, useMemo, useRef, useState } from "react";
import { assetDisplayName } from "../project/assetNames";
import type { AssetEntry, AssetSource, ImportReport } from "../api/types";
import type { Character } from "../gen/Character";
import type { Project } from "../gen/Project";
import { AnimatedImage } from "../components/AnimatedImage";
import { AnimationImportDialog } from "../components/AnimationImportDialog";
import type { AnimationImportResult } from "../api/types";
import { estimateAnimationMemory } from "../assets/animation";
import { invalidateAllPreviews } from "../assets/preview";
import { useEditor } from "../store";
import { DetailsFold } from "../components/DetailsFold";
import { ErrorNotice } from "../components/ErrorNotice";
import { t, tp, getLocale } from "../i18n";
import { errorMessage, errorPresentation } from "../errors";
import { presentError } from "../problems/present";
import { formatFileSize } from "../project/exportSteps";
import { assetDeleteStep, assetReferences, formatAssetReference, removeAssetCredit } from "../project/references";
import { CharactersScreen } from "./CharactersScreen";
import { AssetCreditBlock } from "./AssetCreditBlock";
import { assetsWithoutLicence, creditBadge, markOwnWork, type CreditBadge } from "../project/assetCredits";
import { gameLookImages } from "../project/themeImages";
import { useThemeImageSlices } from "../project/useThemeImages";
import { loadAudioSupport, startAudioPreview } from "../assets/audio";

type Section = "characters" | "backgrounds" | "pictures" | "music" | "fonts";

const SECTIONS: { id: Section; labelKey: Parameters<typeof t>[0] }[] = [
  { id: "characters", labelKey: "assets.tab.characters" },
  { id: "backgrounds", labelKey: "assets.tab.backgrounds" },
  { id: "pictures", labelKey: "assets.tab.pictures" },
  { id: "music", labelKey: "assets.tab.music" },
  { id: "fonts", labelKey: "assets.tab.fonts" },
];

const KINDS = [
  { id: "image", labelKey: "assets.kind.image" },
  { id: "audio", labelKey: "assets.kind.audio" },
  { id: "font", labelKey: "assets.kind.font" },
] as const;
type Kind = (typeof KINDS)[number]["id"];

function assetSection(
  asset: AssetEntry,
  project: Project,
  theme: ReturnType<typeof useEditor.getState>["snapshot"] extends infer S
    ? S extends { theme: infer T } ? T : never : never,
  screens: ReturnType<typeof useEditor.getState>["snapshot"] extends infer S
    ? S extends { screens: infer T } ? T : never : never,
): Exclude<Section, "characters"> {
  if (asset.kind === "audio") return "music";
  if (asset.kind === "font") return "fonts";
  if (asset.kind !== "image" && asset.kind !== "animation") return "pictures";
  const refs = assetReferences(project, theme, screens, asset.path);
  const isBackground = refs.some(
    (ref) =>
      (ref.kind === "scene" && ref.type === "background") ||
      ((ref.kind === "theme" || ref.kind === "screens") && /background/i.test(ref.path)),
  );
  return isBackground ? "backgrounds" : "pictures";
}

export type PendingAsset = { path: string; section: Section };

/**
 * One step of the Library's asset selection (section/selection effect).
 * `pending` is an asset another screen asked to open ("Open in Library"): it wins
 * over the first-in-section default once its section is shown. Until then the
 * step changes nothing, so an effect running with the old section in the same
 * commit can't clear the requested asset (P6 F4).
 * `selected: undefined` means "keep the current selection".
 */
export function assetSelectionStep({
  section,
  paths,
  selected,
  pending,
}: {
  section: Section;
  paths: string[];
  selected: string | null;
  pending: PendingAsset | null;
}): { selected?: string | null; clearCharacter?: boolean; pendingDone: boolean } {
  if (pending) {
    if (section !== pending.section) return { pendingDone: false };
    if (paths.includes(pending.path)) {
      return { selected: pending.path === selected ? undefined : pending.path, clearCharacter: true, pendingDone: true };
    }
  }
  const pendingDone = Boolean(pending);
  if (section === "characters") return { selected: selected === null ? undefined : null, pendingDone };
  if (selected && paths.includes(selected)) return { pendingDone };
  return { selected: paths[0] ?? null, clearCharacter: true, pendingDone };
}

export { assetDisplayName };

function fileLabel(path: string): string {
  return path.split("/").pop() ?? path;
}


function assetStem(path: string): string {
  return fileLabel(path).replace(/(\.anim\.json|\.[^.]+)$/i, "");
}

function withAssetExtension(path: string, input: string): string {
  const extension = /\.anim\.json$/i.test(path)
    ? ".anim.json"
    : (/\.[^.]+$/.exec(fileLabel(path))?.[0] ?? "");
  let stem = input.trim();
  if (extension && stem.toLowerCase().endsWith(extension.toLowerCase())) {
    stem = stem.slice(0, -extension.length);
  }
  return `${stem}${extension}`;
}

/** The same size wording as export: «1,3 КБ» / "1.3 kB". */
const humanSize = (bytes: number) => formatFileSize(bytes, getLocale());

function assetKindLabel(kind: AssetEntry["kind"], source = false): string {
  if (source) return t("assets.kind.source");
  switch (kind) {
    case "animation": return t("assets.kind.animation");
    case "image": return t("assets.kind.image");
    case "audio": return t("assets.kind.audio");
    case "font": return t("assets.kind.font");
    case "licence": return t("assets.kind.licence");
    default: return t("assets.kind.other");
  }
}

function characterScenes(project: Project, id: string): number {
  let count = 0;
  for (const scene of Object.values(project.scenes)) {
    const used = scene.steps.some(
      (step) =>
        ("character" in step && step.character === id) ||
        ("speaker" in step && step.speaker === id),
    );
    if (used) count += 1;
  }
  return count;
}

function Picture({ path }: { path: string | null }) {
  const api = useEditor((state) => state.api);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    setUrl(null);
    if (!path || path.endsWith(".anim.json")) return;
    void api.assetPreview(path).then((value) => {
      if (!alive) return;
      if (value?.startsWith("blob:")) created = value;
      setUrl(value);
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [api, path]);
  if (path?.endsWith(".anim.json")) return <AnimatedImage asset={path} className="library-picture" />;
  return (
    <div className="library-picture">
      {url ? <img src={url} alt="" /> : <span aria-hidden="true">▧</span>}
    </div>
  );
}

function kindIcon(kind: AssetEntry["kind"]): string {
  if (kind === "audio") return "♪";
  if (kind === "font") return "Aa";
  if (kind === "animation") return "▶";
  return "▧";
}

function CharacterCard({ character, project, active, onOpen }: {
  character: Character;
  project: Project;
  active: boolean;
  onOpen: () => void;
}) {
  const first = Object.values(character.expressions)[0] ?? null;
  const scenes = characterScenes(project, character.id);
  return (
    <button type="button" className={`library-card character-card${active ? " active" : ""}`} onClick={onOpen}>
      <Picture path={first} />
      <strong>{character.display_name}</strong>
      <span className="muted">
        {tp("assets.expressionCount", Object.keys(character.expressions).length)},{" "}
        {tp("assets.sceneCountShort", scenes)}
      </span>
    </button>
  );
}

function AnimationSummary({ asset }: { asset: string }) {
  const api = useEditor((state) => state.api);
  const [info, setInfo] = useState<import("../api/types").AnimationInfo | null>(null);
  useEffect(() => {
    let alive = true;
    void api.animationInfo(asset).then((value) => { if (alive) setInfo(value); }).catch(() => undefined);
    return () => { alive = false; };
  }, [api, asset]);
  if (!info) return null;
  const estimate = estimateAnimationMemory(info);
  return (
    <div className="animation-summary" data-testid="animation-summary">
      <span className="muted">{t("animation.frames")}: {info.frame_count} · {info.mode} · ×{info.scale}</span>
      <span className="muted">{t("animation.estimate", { frames: info.frame_count, width: estimate.width, height: estimate.height, mb: estimate.mb.toFixed(1) })}</span>
    </div>
  );
}

function AssetDetail({
  asset,
  project,
  theme,
  screens,
  renaming,
  newName,
  setNewName,
  onRenameStart,
  onPlay,
  onRenameCancel,
  onRename,
  onDelete,
  gameLook,
  focusCredit,
}: {
  asset: AssetEntry;
  project: Project;
  theme: ReturnType<typeof useEditor.getState>["snapshot"] extends infer S
    ? S extends { theme: infer T } ? T : never : never;
  screens: ReturnType<typeof useEditor.getState>["snapshot"] extends infer S
    ? S extends { screens: infer T } ? T : never : never;
  renaming: boolean;
  newName: string;
  setNewName: (value: string) => void;
  onRenameStart: () => void;
  onPlay: () => void | Promise<void>;
  onRenameCancel: () => void;
  onRename: () => void;
  onDelete: () => void;
  /** The picture sits under "Game look". */
  gameLook: boolean;
  focusCredit?: boolean;
}) {
  const refs = assetReferences(project, theme, screens, asset.path);
  return (
    <div className="library-detail" data-testid="library-asset-detail">
      {asset.kind === "image" || asset.kind === "animation" ? (
        <Picture path={asset.path} />
      ) : (
        <div className="library-picture kind" aria-hidden="true">{kindIcon(asset.kind)}</div>
      )}
      <h3>{assetDisplayName(asset.path)}</h3>
      <p className="muted">{assetKindLabel(asset.kind, asset.animation_source)} · {humanSize(asset.bytes)}</p>
      <div className="row">
        {asset.kind === "audio" && (
          <button type="button" className="small" onClick={() => void onPlay()}>{t("assets.play")}</button>
        )}
        <button type="button" className="small" onClick={onRenameStart}>{t("common.rename")}</button>
        <button type="button" className="small danger strong" onClick={onDelete}>{t("common.delete")}</button>
      </div>
      {renaming && (
        <div className="library-detail-rename">
          <input
            value={newName}
            onChange={(event) => setNewName(event.target.value)}
            aria-label={t("assets.newName", { path: assetDisplayName(asset.path) })}
          />
          <div className="row">
            <button type="button" className="small" onClick={onRename}>{t("common.ok")}</button>
            <button type="button" className="small" onClick={onRenameCancel}>{t("common.cancel")}</button>
          </div>
        </div>
      )}
      <div className="library-usage">
        {refs.length === 0 && gameLook ? (
          // Game look swapped out by a style: no "Used by:" heading above "not used".
          <p className="muted">{t("assets.notUsedAnywhere")}</p>
        ) : (
          <strong>{t("assets.usedBy")}</strong>
        )}
        {refs.length === 0 ? (
          !gameLook && <p className="muted">{t("assets.notUsed")}</p>
        ) : (
          <ul>
            {refs.map((ref, index) => (
              <li key={`${ref.kind}-${index}`}>{formatAssetReference(ref)}</li>
            ))}
          </ul>
        )}
      </div>
      {asset.kind !== "licence" && !asset.animation_source && <AssetCreditBlock asset={asset} focusIssue={focusCredit} />}
    </div>
  );
}

function CreditBadgeView({ badge }: { badge: CreditBadge | null }) {
  if (!badge) return null;
  if (badge.kind === "missing") {
    return <span className="asset-credit-badge missing" data-testid="asset-credit-badge" data-licence="" title={t("credits.badge.missing")} aria-label={t("credits.badge.missing")} />;
  }
  return (
    <span className="asset-credit-badge" data-testid="asset-credit-badge" data-licence={badge.licence}>
      {t(`credits.badge.${badge.licence}` as Parameters<typeof t>[0])}
    </span>
  );
}

export function LibraryScreen() {
  const { snapshot, api, infoMock, applyAssetRename, mutateProject } = useEditor();
  const themeSlices = useThemeImageSlices();
  const [section, setSection] = useState<Section>("characters");
  const [query, setQuery] = useState("");
  const [importMenuOpen, setImportMenuOpen] = useState(false);
  const [selectedCharacter, setSelectedCharacter] = useState<string | null>(null);
  const [selectedAsset, setSelectedAsset] = useState<string | null>(null);
  const requestedAsset = useEditor((state) => state.requestedAsset ?? null);
  const requestedAssets = useEditor((state) => state.requestedAssets ?? null);
  // "Show in Library" after a style (#w3djrmeg): these cards wear the
  // selection frame together until the artist picks another card.
  const [shownAssets, setShownAssets] = useState<string[]>([]);
  const scrollTo = useRef<string | null>(null);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("image");
  const [files, setFiles] = useState<File[]>([]);
  const [licences, setLicences] = useState<File[]>([]);
  const [nativeFiles, setNativeFiles] = useState<string[]>([]);
  const [nativeLicences, setNativeLicences] = useState<string[]>([]);
  const [report, setReport] = useState<ImportReport | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [audioError, setAudioError] = useState(false);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [newName, setNewName] = useState("");
  const [pendingDelete, setPendingDelete] = useState<{ asset: AssetEntry; refs: string[] } | null>(null);
  const [animationOpen, setAnimationOpen] = useState(false);
  // "No licence (N)": the files without a licence when the chip was pressed,
  // kept in the list while the artist fills them in.
  const [noLicencePaths, setNoLicencePaths] = useState<string[] | null>(null);
  const [focusCredit, setFocusCredit] = useState<string | null>(null);
  const [ownConfirm, setOwnConfirm] = useState(false);
  const [ownDone, setOwnDone] = useState<{ count: number; project: Project } | null>(null);
  const audioStop = useRef<(() => void) | null>(null);
  useEffect(() => () => audioStop.current?.(), []);
  useEffect(() => {
    if (error !== null && error !== t("assets.audioUnavailable")) setAudioError(false);
  }, [error]);
  const pendingAsset = useRef<PendingAsset | null>(null);
  useEffect(() => {
    if (!requestedAsset) return;
    const latest = useEditor.getState().snapshot;
    const asset = latest?.assets.find((item) => item.path === requestedAsset);
    if (latest && asset) {
      const filter = useEditor.getState().requestedLibraryFilter ?? null;
      const noLicence =
        filter === "no_licence"
          ? assetsWithoutLicence(latest.project, latest.assets.filter((item) => item.kind !== "licence"), latest.theme)
              .map((item) => item.path)
          : [];
      if (noLicence.includes(requestedAsset)) {
        // The licence warning's Fix: the "No licence (N)" list with the file selected.
        pendingAsset.current = { path: requestedAsset, section: "pictures" };
        setNoLicencePaths(noLicence);
        setFocusCredit(requestedAsset);
        setSelectedCharacter(null);
        setSelectedAsset(requestedAsset);
        useEditor.setState({ requestedAsset: null, requestedLibraryFilter: null });
        return;
      }
      const target = assetSection(asset, latest.project, latest.theme, latest.screens);
      pendingAsset.current = { path: requestedAsset, section: target };
      setNoLicencePaths(null);
      setFocusCredit(requestedAsset);
      setSection(target);
      setSelectedCharacter(null);
      setSelectedAsset(requestedAsset);
      useEditor.setState({ requestedAsset: null, requestedLibraryFilter: null });
    }
  }, [requestedAsset]);
  useEffect(() => {
    if (!requestedAssets) return;
    useEditor.setState({ requestedAssets: null });
    const latest = useEditor.getState().snapshot;
    const first = latest?.assets.find((item) => item.path === requestedAssets[0]);
    if (!latest || !first) return;
    const target = assetSection(first, latest.project, latest.theme, latest.screens);
    pendingAsset.current = { path: first.path, section: target };
    setNoLicencePaths(null);
    setFocusCredit(null);
    setQuery("");
    setSection(target);
    setSelectedCharacter(null);
    setSelectedAsset(first.path);
    setShownAssets(requestedAssets);
    scrollTo.current = first.path;
  }, [requestedAssets]);
  useEffect(() => {
    const path = scrollTo.current;
    if (!path) return;
    const card = document.querySelector(`.library-asset-grid [data-asset-path="${CSS.escape(path)}"]`);
    if (!card) return;
    scrollTo.current = null;
    card.scrollIntoView?.({ block: "nearest" });
  });
  useEffect(() => {
    if (!importMenuOpen) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setImportMenuOpen(false);
      }
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target as Element | null;
      if (!target?.closest(".library-import-wrap")) setImportMenuOpen(false);
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("pointerdown", onPointer);
    };
  }, [importMenuOpen]);

  useEffect(() => {
    const receive = (event: Event) => {
      const dropped = (event as CustomEvent<File[]>).detail ?? [];
      if (dropped.length === 0) return;
      setSection("pictures");
      setKind("image");
      setFiles(dropped);
      setLicences([]);
      setNativeFiles([]);
      setNativeLicences([]);
      setReport(null);
      setError(null);
      setOpen(true);
    };
    window.addEventListener("vn-assets-drop", receive);
    return () => window.removeEventListener("vn-assets-drop", receive);
  }, []);

  const project = snapshot?.project;
  const characters = useMemo(
    () =>
      project
        ? Object.values(project.characters).sort((a, b) => a.display_name.localeCompare(b.display_name))
        : [],
    [project],
  );
  const artAssets = useMemo(
    () =>
      (snapshot?.assets ?? [])
        .filter((asset) => asset.kind !== "licence")
        .sort((a, b) => assetDisplayName(a.path).localeCompare(assetDisplayName(b.path))),
    [snapshot?.assets],
  );

  const missingLicence = useMemo(
    () => (project ? assetsWithoutLicence(project, artAssets, snapshot?.theme) : []),
    [artAssets, project, snapshot?.theme],
  );
  const sectionAssets = useMemo(() => {
    if (!project || !snapshot) return [];
    if (noLicencePaths) return artAssets.filter((asset) => noLicencePaths.includes(asset.path));
    if (section === "characters") return [];
    return artAssets.filter(
      (asset) => assetSection(asset, project, snapshot.theme, snapshot.screens) === section,
    );
  }, [artAssets, project, section, snapshot, noLicencePaths]);

  useEffect(() => {
    if (!project) return;
    if (section === "characters" && (!selectedCharacter || !project.characters[selectedCharacter])) {
      setSelectedCharacter(characters[0]?.id ?? null);
    }
  }, [project, section, characters, selectedCharacter]);

  useEffect(() => {
    const step = assetSelectionStep({
      // The chip list spans sections; any asset section gives the same step.
      section: noLicencePaths ? "pictures" : section,
      paths: sectionAssets.map((asset) => asset.path),
      selected: selectedAsset,
      pending: pendingAsset.current,
    });
    if (step.pendingDone) pendingAsset.current = null;
    if (step.selected !== undefined) setSelectedAsset(step.selected);
    if (step.clearCharacter) setSelectedCharacter(null);
  }, [section, sectionAssets, selectedAsset, noLicencePaths]);

  if (!snapshot || !project) return null;
  const gameLook = themeSlices.slices ? gameLookImages(themeSlices.slices, themeSlices.earlier) : new Set<string>();
  const needle = query.trim().toLowerCase();
  const filteredCharacters = characters.filter(
    (character) =>
      !needle || `${character.display_name} ${character.id}`.toLowerCase().includes(needle),
  );
  const filteredAssets = sectionAssets.filter(
    (asset) =>
      !needle ||
      `${assetDisplayName(asset.path)} ${fileLabel(asset.path)} ${asset.kind}`
        .toLowerCase()
        .includes(needle),
  );
  const selectedAssetEntry = selectedAsset
    ? sectionAssets.find((asset) => asset.path === selectedAsset) ?? null
    : null;

  function addCharacter() {
    if (!project) return;
    const base = "character";
    let id = base;
    let index = 2;
    while (project.characters[id]) id = `${base}_${index++}`;
    mutateProject((current) => ({
      ...current,
      characters: {
        ...current.characters,
        [id]: {
          id,
          display_name: t("characters.newCharacter"),
          name_color: undefined,
          expressions: {},
        },
      },
    }));
    setSection("characters");
    setQuery("");
    setSelectedCharacter(id);
    setSelectedAsset(null);
  }

  async function playAsset(asset: AssetEntry) {
    audioStop.current?.();
    audioStop.current = null;
    const support = await loadAudioSupport(api);
    if (!support.available) {
      setError(t("assets.audioUnavailable"));
      setAudioError(true);
      return;
    }
    const url = await api.assetPreview(asset.path);
    if (!url) return;
    setError(null);
    audioStop.current = startAudioPreview(url, {
      available: support.available,
      unavailableMessage: support.reason ?? undefined,
      onStatus: (status) => {
        if (status.state === "unavailable") {
          setError(t("assets.audioUnavailable"));
          setAudioError(true);
        }
      },
    });
  }

  function selectAssetInSection(path: string) {
    const latest = useEditor.getState().snapshot;
    const asset = latest?.assets.find((item) => item.path === path);
    if (!latest || !asset) return;
    setSection(assetSection(asset, latest.project, latest.theme, latest.screens));
    setQuery("");
    setSelectedAsset(path);
    setSelectedCharacter(null);
  }

  async function refresh() {
    const assets = await api.assetsList();
    invalidateAllPreviews();
    window.dispatchEvent(new Event("vn-assets-changed"));
    const current = useEditor.getState().snapshot;
    if (current) useEditor.setState({ snapshot: { ...current, assets } });
  }

  async function pickNativeFiles(nextKind: Kind | "licence") {
    setError(null);
    try {
      const paths = await api.pickImportFiles(nextKind);
      if (nextKind === "licence") setNativeLicences(paths);
      else setNativeFiles(paths);
    } catch (cause) {
      setError(cause);
    }
  }

  async function runImport() {
    setError(null);
    setReport(null);
    try {
      let sources: AssetSource[] = [];
      if (infoMock) {
        sources = await Promise.all(
          files.map(async (file) => ({
            kind: "bytes" as const,
            name: file.name,
            bytes: Array.from(new Uint8Array(await file.arrayBuffer())),
          })),
        );
        if (kind === "font") {
          for (const licence of licences) {
            sources.push({
              kind: "bytes",
              name: licence.name,
              bytes: Array.from(new Uint8Array(await licence.arrayBuffer())),
            });
          }
        }
      } else {
        // Native: the modal's choose buttons store paths; Import without a
        // prior choice opens one picker and imports exactly that selection.
        let paths = nativeFiles;
        if (paths.length === 0) {
          paths = await api.pickImportFiles(kind);
          if (paths.length > 0) setNativeFiles(paths);
        }
        sources = paths.map((path) => ({ kind: "path" as const, path }));
        if (kind === "font") {
          let licencePaths = nativeLicences;
          if (licencePaths.length === 0) {
            licencePaths = await api.pickImportFiles("licence");
            if (licencePaths.length > 0) setNativeLicences(licencePaths);
          }
          sources.push(...licencePaths.map((path) => ({ kind: "path" as const, path })));
        }
      }
      if (sources.length === 0) {
        setError(t("assets.chooseFile"));
        return;
      }
      if (kind === "font") {
        const hasLicence = infoMock
          ? licences.length > 0
          : sources.some((source) => source.kind === "path" && /\.(txt|md)$/i.test(source.path ?? ""));
        if (!hasLicence) {
          setError(t("assets.fontLicence"));
          return;
        }
      }
      const result = await api.assetsImport({ kind, sources });
      setReport(result);
      await refresh();
      if (result.imported.length > 0) selectAssetInSection(result.imported[0]);
      if (result.errors.length === 0) {
        setFiles([]);
        setLicences([]);
        setNativeFiles([]);
        setNativeLicences([]);
      }
    } catch (cause) {
      setError(cause);
    }
  }

  async function remove(asset: AssetEntry, confirmed: boolean) {
    try {
      // C2: decide on the live store (unsaved edits count), not on the saved
      // project the host would check.
      const live = useEditor.getState().snapshot;
      const step = assetDeleteStep(live, asset.path, confirmed);
      if (step.kind === "confirm") {
        setPendingDelete({ asset, refs: step.refs.map(formatAssetReference) });
        return;
      }
      const report = await api.assetsDelete({ asset: asset.path, force: step.force });
      setPendingDelete(null);
      // The file's credit entry goes with it, under the same confirmation. The
      // removal is an edit, so Undo brings the entry back (the file stays
      // deleted): Problems then offers "Remove entry" (#itrtuxc5).
      if (report.removed !== false) useEditor.getState().mutateProject((project) => removeAssetCredit(project, asset.path));
      await refresh();
      // The missing file shows up in Problems right away, with its fix, so
      // Problems and the preview banner never disagree.
      await useEditor.getState().validateNow();
    } catch (cause) {
      setError(cause);
    }
  }

  async function rename(asset: AssetEntry) {
    setError(null);
    const nextName = withAssetExtension(asset.path, newName);
    if (!nextName || nextName === fileLabel(asset.path)) {
      if (nextName === fileLabel(asset.path)) setRenaming(null);
      return;
    }
    try {
      const oldPath = asset.path;
      const result = await api.assetsRename({ asset: oldPath, new_name: nextName });
      await applyAssetRename(oldPath, result.asset);
      if (selectedAsset === oldPath) setSelectedAsset(result.asset);
      setRenaming(null);
      setNewName("");
      await refresh();
    } catch (cause) {
      setError(cause);
    }
  }

  const showCharacterDetail = section === "characters" && !noLicencePaths;
  const showAssetDetail = section !== "characters" || Boolean(noLicencePaths);
  const assetMatches = (asset: AssetEntry) =>
    !needle || `${assetDisplayName(asset.path)} ${fileLabel(asset.path)} ${asset.kind}`.toLowerCase().includes(needle);
  const otherMatches = needle
    ? SECTIONS.filter((item) => item.id !== section)
        .map((item) => ({
          ...item,
          count:
            item.id === "characters"
              ? characters.filter((character) => `${character.display_name} ${character.id}`.toLowerCase().includes(needle)).length
              : artAssets.filter(
                  (asset) =>
                    assetSection(asset, project, snapshot.theme, snapshot.screens) === item.id &&
                    assetMatches(asset),
                ).length,
        }))
        .filter((item) => item.count > 0)
    : [];
  const emptyResult = () =>
    needle ? (
      <div className="library-empty" data-testid="library-empty">
        <p className="muted">{t("assets.nothingFound")}</p>
        {otherMatches.length > 0 && (
          <div className="library-empty-links">
            {otherMatches.map((item) => (
              <button key={item.id} type="button" onClick={() => { pendingAsset.current = null; setSection(item.id); }}>
                {`${t(item.labelKey)}: ${item.count}`}
              </button>
            ))}
          </div>
        )}
      </div>
    ) : (
      <p className="muted">{t("assets.empty")}</p>
    );
  const detailCharacter = selectedCharacter && characters.some((c) => c.id === selectedCharacter)
    ? selectedCharacter
    : null;

  // The artist's own pictures first, then the game's look in its own group (QA N2).
  const ownAssets = filteredAssets.filter((asset) => !gameLook.has(asset.path));
  const lookAssets = filteredAssets.filter((asset) => gameLook.has(asset.path));
  const assetCard = (asset: AssetEntry) => (
              <li key={asset.path} className={`asset-card${selectedAsset === asset.path ? " active" : ""}${shownAssets.includes(asset.path) ? " highlighted" : ""}`} data-asset-path={asset.path}>
                <button
                  type="button"
                  className="asset-card-pick"
                  onClick={() => {
                    setShownAssets([]);
                    setSelectedAsset(asset.path);
                    setFocusCredit(null);
                    setSelectedCharacter(null);
                  }}
                >
                  {asset.kind === "animation" ? (
                    <AnimatedImage asset={asset.path} className="thumb" />
                  ) : asset.kind === "image" ? (
                    <Thumb path={asset.path} />
                  ) : (
                    <div className="thumb kind" title={assetKindLabel(asset.kind, asset.animation_source)} aria-label={assetKindLabel(asset.kind, asset.animation_source)}>{kindIcon(asset.kind)}</div>
                  )}
                  <strong>{assetDisplayName(asset.path)}</strong>
                  <CreditBadgeView badge={creditBadge(project, asset, snapshot.theme)} />
                  <span className="muted asset-size">{asset.kind === "animation" ? assetKindLabel(asset.kind) : humanSize(asset.bytes)}</span>
                </button>
                {asset.kind === "audio" && (
                  <button
                    type="button"
                    className="small asset-card-play"
                    aria-label={`${t("assets.play")}: ${assetDisplayName(asset.path)}`}
                    onClick={() => void playAsset(asset)}
                  >
                    ▶
                  </button>
                )}
                {asset.kind === "animation" && <AnimationSummary asset={asset.path} />}
              </li>
  );

  return (
    <div className="library-layout" data-testid="library-screen">
      <main className="library-main">
        <div className="library-head">
          <h2>{t("assets.library")}</h2>
          <div className="library-search-row">
            <input
              type="search"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              aria-label={t("assets.librarySearch")}
              placeholder={t("assets.searchPlaceholder")}
            />
            <div className="library-import-wrap">
              <button
                type="button"
                className="primary library-import-button"
                aria-haspopup="menu"
                aria-expanded={importMenuOpen}
                onClick={() => setImportMenuOpen((value) => !value)}
              >
                {t("assets.import")}
              </button>
              {importMenuOpen && (
                <div className="library-import-menu" role="menu" data-testid="library-import-menu">
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      setKind(section === "music" ? "audio" : section === "fonts" ? "font" : "image");
                      setNativeFiles([]);
                      setNativeLicences([]);
                      setOpen(true);
                    }}
                  >
                    {t("assets.importFiles")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setImportMenuOpen(false);
                      addCharacter();
                    }}
                  >
                    {t("characters.newCharacter")}
                  </button>
                  <button
                    type="button"
                    role="menuitem"
                    data-testid="import-animation"
                    onClick={() => {
                      setImportMenuOpen(false);
                      setAnimationOpen(true);
                    }}
                  >
                    {t("assets.importAnimation")}
                  </button>
                </div>
              )}
            </div>
          </div>
          <div className="library-filters" role="group" aria-label={t("assets.library")}>
            {SECTIONS.map((item) => (
              <button
                key={item.id}
                type="button"
                aria-pressed={!noLicencePaths && section === item.id}
                className={!noLicencePaths && section === item.id ? "active" : ""}
                onClick={() => { pendingAsset.current = null; setNoLicencePaths(null); setSection(item.id); }}
                data-testid={`library-tab-${item.id}`}
              >
                {t(item.labelKey)}
              </button>
            ))}
          </div>
          <div className="library-credit-row">
            {(missingLicence.length > 0 || noLicencePaths) && (
              <button
                type="button"
                className={`library-credit-chip${noLicencePaths ? " active" : ""}`}
                aria-pressed={Boolean(noLicencePaths)}
                data-testid="library-no-licence"
                onClick={() => {
                  pendingAsset.current = null;
                  setNoLicencePaths(noLicencePaths ? null : missingLicence.map((asset) => asset.path));
                }}
              >
                <span className="asset-credit-badge missing" aria-hidden="true" />
                {t("credits.noLicenceChip", { count: missingLicence.length })}
              </button>
            )}
            <button
              type="button"
              className="small"
              data-testid="library-all-mine"
              disabled={missingLicence.length === 0}
              title={missingLicence.length === 0 ? t("credits.allMineNone") : undefined}
              aria-expanded={ownConfirm}
              onClick={() => setOwnConfirm(true)}
            >
              {t("credits.allMine")}
            </button>
            {missingLicence.length === 0 && <span className="muted library-credit-reason" data-testid="library-all-mine-none">{t("credits.allMineNone")}</span>}
          </div>
          {ownConfirm && missingLicence.length > 0 && (
            <div className="library-own-confirm" role="alertdialog" data-testid="library-all-mine-confirm">
              <p>{tp("credits.allMineConfirm", missingLicence.length)}</p>
              <button type="button" data-testid="library-all-mine-cancel" onClick={() => setOwnConfirm(false)}>{t("common.cancel")}</button>
              <button
                type="button"
                className="primary"
                data-testid="library-all-mine-mark"
                onClick={() => {
                  const paths = missingLicence.map((asset) => asset.path);
                  setOwnConfirm(false);
                  mutateProject((current) => markOwnWork(current, paths));
                  const after = useEditor.getState().snapshot?.project;
                  if (after && after !== project) setOwnDone({ count: paths.length, project: after });
                }}
              >
                {t("credits.allMineMark")}
              </button>
            </div>
          )}
          {ownDone && ownDone.project === project && (
            <p className="library-own-done" role="status" data-testid="library-all-mine-done">
              {tp("credits.allMineDone", ownDone.count)}{" "}
              <button type="button" className="v2-link-button" data-testid="library-all-mine-undo" onClick={() => { setOwnDone(null); useEditor.getState().undo(); }}>
                {t("shell.undo")}
              </button>
            </p>
          )}
        </div>

        {section === "characters" && !noLicencePaths ? (
          filteredCharacters.length === 0 ? (
            emptyResult()
          ) : (
            <div className="library-grid">
              {filteredCharacters.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  project={project}
                  active={selectedAsset === null && detailCharacter === character.id}
                  onOpen={() => {
                    setSelectedCharacter(character.id);
                    setSelectedAsset(null);
                  }}
                />
              ))}
            </div>
          )
        ) : filteredAssets.length === 0 ? (
          emptyResult()
        ) : (
          <>
            <ul className="asset-grid library-asset-grid">
              {ownAssets.map(assetCard)}
            </ul>
            {lookAssets.length > 0 && (
              <section className="library-game-look" data-testid="library-game-look">
                <h3>{t("assets.gameLook")}</h3>
                <ul className="asset-grid library-asset-grid">
                  {lookAssets.map(assetCard)}
                </ul>
              </section>
            )}
          </>
        )}
        <ErrorNotice error={error} />
        {audioError && !open && <DetailsFold details={{ code: "audio.preview.unavailable", raw: t("audio.unavailable") }} />}
      </main>

      <aside className="library-detail-panel" data-testid="library-detail">
        {showAssetDetail && selectedAssetEntry ? (
          <>
            <AssetDetail
              asset={selectedAssetEntry}
              project={project}
              theme={snapshot.theme}
              screens={snapshot.screens}
              renaming={renaming === selectedAssetEntry.path}
              newName={newName}
              setNewName={setNewName}
              onRenameStart={() => {
                setRenaming(selectedAssetEntry.path);
                setNewName(assetStem(selectedAssetEntry.path));
              }}
              onPlay={() => playAsset(selectedAssetEntry)}
              onRenameCancel={() => setRenaming(null)}
              onRename={() => void rename(selectedAssetEntry)}
              onDelete={() => void remove(selectedAssetEntry, false)}
              gameLook={gameLook.has(selectedAssetEntry.path)}
              focusCredit={focusCredit === selectedAssetEntry.path}
            />
            {pendingDelete?.asset.path === selectedAssetEntry.path && (
              <div className="reference-warning">
                <p data-testid="delete-used-count">{tp("assets.usedInPlaces", pendingDelete.refs.length)}</p>
                <button type="button" data-testid="delete-cancel" onClick={() => setPendingDelete(null)}>{t("common.cancel")}</button>
                <button type="button" className="danger strong" data-testid="delete-anyway" onClick={() => void remove(selectedAssetEntry, true)}>{t("assets.deleteAnyway")}</button>
              </div>
            )}
          </>
        ) : showCharacterDetail && detailCharacter ? (
          <CharactersScreen
            hideList
            selectedId={detailCharacter}
            onSelect={(id) => {
              setSelectedCharacter(id);
              setSelectedAsset(null);
            }}
          />
        ) : (
          <p className="muted">{t("assets.selectItem")}</p>
        )}
      </aside>

      {animationOpen && (
        <AnimationImportDialog
          onClose={() => setAnimationOpen(false)}
          onImported={(result: AnimationImportResult) => {
            setAnimationOpen(false);
            setReport({ imported: [result.asset], skipped: [], errors: [] });
            void refresh().then(() => selectAssetInSection(result.asset));
          }}
        />
      )}

      {open && (
        <div className="modal v2-import-modal" role="dialog" aria-label={t("assets.importTitle")}>
          <div className="panel form v2-import-panel">
            <h2>{t("assets.importTitle")}</h2>
            <div className="v2-import-kind">
              <span id="v2-import-kind-label">{t("assets.kind")}</span>
              <div className="v2-import-kinds" role="radiogroup" aria-labelledby="v2-import-kind-label">
                {KINDS.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    role="radio"
                    aria-checked={kind === item.id}
                    className={kind === item.id ? "active" : ""}
                    onClick={() => {
                      setKind(item.id);
                      setNativeFiles([]);
                      setNativeLicences([]);
                    }}
                  >
                    {t(item.labelKey)}
                  </button>
                ))}
              </div>
            </div>
            <label>
              {t("assets.files")}
              {infoMock ? (
                <input type="file" multiple onChange={(event) => setFiles(Array.from(event.target.files ?? []))} />
              ) : (
                <span className="row">
                  <button type="button" onClick={() => void pickNativeFiles(kind)}>
                    {t("assets.chooseFiles")}
                  </button>
                  <span className="muted">
                    {nativeFiles.length > 0
                      ? nativeFiles.map((path) => path.split(/[\\/]/).pop() ?? path).join(", ")
                      : t("assets.noFilesChosen")}
                  </span>
                </span>
              )}
            </label>
            {kind === "font" && (
              <label>
                {t("assets.licenceFiles")}
                {infoMock ? (
                  <input type="file" multiple accept=".txt,.md,text/plain,text/markdown" onChange={(event) => setLicences(Array.from(event.target.files ?? []))} />
                ) : (
                  <span className="row">
                    <button type="button" onClick={() => void pickNativeFiles("licence")}>
                      {t("assets.chooseFiles")}
                    </button>
                    <span className="muted">
                      {nativeLicences.length > 0
                        ? nativeLicences.map((path) => path.split(/[\\/]/).pop() ?? path).join(", ")
                        : t("assets.noFilesChosen")}
                    </span>
                  </span>
                )}
              </label>
            )}
            <ErrorNotice error={error} />
            {audioError && <DetailsFold details={{ code: "audio.preview.unavailable", raw: t("audio.unavailable") }} />}
            {report && (
              <div className="notice" role="status">
                <span data-testid="import-summary">{tp("assets.addedFiles", report.imported.length)}</span>
                {report.licences ? `; ${t("assets.licences", { count: report.licences })}` : ""}
                {report.errors.length > 0 && (
                  <ul>
                    {report.errors.map((item, index) => {
                      const presented = presentError(item, getLocale());
                      return (
                        <li key={`${item.code}-${index}`} title={presented.details.raw}>
                          {presented.message}
                          {presented.action ? ` — ${presented.action.label}` : ""}
                        </li>
                      );
                    })}
                  </ul>
                )}
                {report.errors.length > 0 && <DetailsFold details={{ code: "asset.import", raw: report.errors.map((item) => { const p = presentError(item, getLocale()); return `${p.details.code}${p.details.path ? ` path: ${p.details.path}` : ""}${p.details.raw ? ` raw: ${p.details.raw}` : ""}`; }).join("\n") }} />}
                {report.skipped.length > 0 && <ul>{report.skipped.map((item) => <li key={item}>{item.split("/").pop()}</li>)}</ul>}
              </div>
            )}
            <div className="row">
              <button type="button" className="primary" onClick={() => void runImport()}>{t("assets.importButton")}</button>
              <button type="button" onClick={() => { setOpen(false); setError(null); setReport(null); setNativeFiles([]); setNativeLicences([]); }}>{t("common.close")}</button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function Thumb({ path }: { path: string }) {
  const api = useEditor((state) => state.api);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    void api.assetPreview(path).then((value) => {
      if (!alive) return;
      if (value?.startsWith("blob:")) created = value;
      setUrl(value);
    });
    return () => {
      alive = false;
      if (created) URL.revokeObjectURL(created);
    };
  }, [api, path]);
  return url ? <img className="thumb" src={url} alt="" /> : <div className="thumb" aria-hidden="true" />;
}
