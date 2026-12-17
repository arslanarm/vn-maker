import { useEffect, useState } from "react";
import type { AssetEntry } from "../api/types";
import type { Character } from "../gen/Character";
import { AnimatedImage } from "../components/AnimatedImage";
import { useEditor } from "../store";
import { t, tp } from "../i18n";
import { CharactersScreen } from "./CharactersScreen";
import { AssetsScreen } from "./AssetsScreen";

type Section = "all" | "characters" | "assets";

function fileLabel(path: string): string {
  return path.split("/").pop() ?? path;
}

function humanSize(bytes: number): string {
  if (bytes < 1024) return t("assets.humanSize.bytes", { value: String(bytes) });
  if (bytes < 1024 * 1024) return t("assets.humanSize.kb", { value: (bytes / 1024).toFixed(1) });
  return t("assets.humanSize.mb", { value: (bytes / (1024 * 1024)).toFixed(1) });
}

function characterScenes(project: import("../gen/Project").Project, id: string): number {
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
    if (!path) return;
    if (path.endsWith(".anim.json")) return;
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

function CharacterCard({ character, project, onOpen }: {
  character: Character;
  project: import("../gen/Project").Project;
  onOpen: () => void;
}) {
  const first = Object.values(character.expressions)[0] ?? null;
  const scenes = characterScenes(project, character.id);
  return (
    <button type="button" className="library-card character-card" onClick={onOpen}>
      <Picture path={first} />
      <strong title={character.display_name}>{character.display_name}</strong>
      <span className="muted">{t("assets.characterName")}</span>
      <span className="muted">{t("assets.usedInScenes", { count: tp("assets.referenceCount", scenes) })}</span>
    </button>
  );
}

function AssetCard({ asset, onOpen }: { asset: AssetEntry; onOpen: () => void }) {
  return (
    <button type="button" className="library-card asset-card" data-asset-path={asset.path} onClick={onOpen}>
      {asset.kind === "animation" ? (
        <AnimatedImage asset={asset.path} className="library-picture" />
      ) : asset.kind === "image" ? (
        <Picture path={asset.path} />
      ) : (
        <div className="library-picture kind">{asset.kind}</div>
      )}
      <strong title={asset.path}>{fileLabel(asset.path)}</strong>
      <span className="muted">{humanSize(asset.bytes)}</span>
    </button>
  );
}

export function LibraryScreen() {
  const { snapshot } = useEditor();
  const [section, setSection] = useState<Section>("all");
  const [query, setQuery] = useState("");
  const [focusCharacter, setFocusCharacter] = useState<string | null>(null);
  const [dropFiles, setDropFiles] = useState<File[] | null>(null);

  useEffect(() => {
    const receive = (event: Event) => {
      const files = (event as CustomEvent<File[]>).detail ?? [];
      if (files.length === 0) return;
      setSection("assets");
      setDropFiles(files);
    };
    window.addEventListener("vn-assets-drop", receive);
    return () => window.removeEventListener("vn-assets-drop", receive);
  }, []);

  if (!snapshot) return null;
  const project = snapshot.project;
  const needle = query.trim().toLowerCase();
  const characters = Object.values(project.characters)
    .sort((a, b) => a.display_name.localeCompare(b.display_name))
    .filter((character) =>
      !needle || `${character.display_name} ${character.id}`.toLowerCase().includes(needle),
    );
  const assets = [...snapshot.assets]
    .filter((asset) => asset.kind !== "licence")
    .sort((a, b) => fileLabel(a.path).localeCompare(fileLabel(b.path)))
    .filter((asset) =>
      !needle || `${fileLabel(asset.path)} ${asset.kind}`.toLowerCase().includes(needle),
    );

  return (
    <section className="library-screen" data-testid="library-screen">
      <div className="library-head">
        <h2>{t("assets.library")}</h2>
        <input
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
          aria-label={t("assets.librarySearch")}
          placeholder={t("assets.librarySearch")}
        />
        <div className="library-filters" role="group" aria-label={t("assets.library")}>
          <button
            type="button"
            className={section === "all" ? "active" : ""}
            onClick={() => setSection("all")}
          >
            {t("assets.libraryAll")}
          </button>
          <button
            type="button"
            className={section === "characters" ? "active" : ""}
            onClick={() => setSection("characters")}
          >
            {t("assets.libraryCharacters")}
          </button>
          <button
            type="button"
            className={section === "assets" ? "active" : ""}
            onClick={() => setSection("assets")}
          >
            {t("assets.libraryAssets")}
          </button>
        </div>
      </div>

      {section === "characters" && (
        <CharactersScreen search={query} focusId={focusCharacter} />
      )}
      {section === "assets" && (
        <AssetsScreen
          search={query}
          dropFiles={dropFiles}
          onDropConsumed={() => setDropFiles(null)}
        />
      )}
      {section === "all" && (
        <div className="library-all">
          <h3>{t("assets.libraryCharacters")}</h3>
          {characters.length === 0 ? (
            <p className="muted">{t("assets.empty")}</p>
          ) : (
            <div className="library-grid">
              {characters.map((character) => (
                <CharacterCard
                  key={character.id}
                  character={character}
                  project={project}
                  onOpen={() => {
                    setFocusCharacter(character.id);
                    setSection("characters");
                  }}
                />
              ))}
            </div>
          )}
          <h3>{t("assets.libraryAssets")}</h3>
          {assets.length === 0 ? (
            <p className="muted">{t("assets.empty")}</p>
          ) : (
            <div className="library-grid">
              {assets.map((asset) => (
                <AssetCard key={asset.path} asset={asset} onOpen={() => setSection("assets")} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
