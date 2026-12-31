import { useEffect, useRef, useState } from "react";
import { t, tp } from "../i18n";
import type { Character } from "../gen/Character";
import type { AssetEntry } from "../api/types";
import { AssetPicker } from "../components/AssetPicker";
import { AnimatedImage } from "../components/AnimatedImage";
import { AnimationImportDialog } from "../components/AnimationImportDialog";
import { useCommitOnSave } from "../commitOnSave";
import { useEditor } from "../store";
import { uniqueSlug } from "../project/slug";
import { expressionReferences, formatExpressionReference } from "../project/references";

function characterReferences(project: import("../gen/Project").Project, id: string): string[] {
  const refs: string[] = [];
  for (const [sceneId, scene] of Object.entries(project.scenes)) {
    scene.steps.forEach((step, index) => {
      if (("character" in step && step.character === id) || ("speaker" in step && step.speaker === id)) {
        refs.push(t("characters.reference", { scene: sceneId, step: index + 1, type: step.type }));
      }
    });
  }
  return refs;
}

function Sprite({ path }: { path: string | undefined }) {
  const api = useEditor((state) => state.api);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    if (!path) {
      setUrl(null);
      return;
    }
    void api.assetPreview(path).then((value) => alive && setUrl(value));
    return () => {
      alive = false;
    };
  }, [api, path]);
  if (path?.endsWith(".anim.json")) {
    return <AnimatedImage asset={path} className="sprite-preview" />;
  }
  return url ? <img className="sprite-preview" src={url} alt="" /> : <div className="sprite-preview" />;
}

function ExpressionThumb({ path }: { path: string }) {
  const api = useEditor((state) => state.api);
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    let created: string | null = null;
    setUrl(null);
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
  if (path.endsWith(".anim.json")) {
    return <AnimatedImage asset={path} className="emotion-thumb" />;
  }
  return (
    <div className="emotion-thumb">
      {url ? <img src={url} alt="" /> : <span aria-hidden="true">▧</span>}
    </div>
  );
}

/** Written when the field is left, or by Ctrl+S. */
function ExpressionName({ name, onRename }: { name: string; onRename: (next: string) => void }) {
  const field = useRef<HTMLInputElement>(null);
  const commit = () => {
    const next = field.current?.value.trim();
    if (next && next !== name) onRename(next);
  };
  useCommitOnSave(commit);
  return <input ref={field} defaultValue={name} onBlur={commit} aria-label={t("characters.expressionName", { name })} />;
}

export function CharactersScreen({
  search = "",
  selectedId,
  onSelect,
  hideList = false,
}: {
  search?: string;
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  hideList?: boolean;
}) {
  const { snapshot, mutateProject, api } = useEditor();
  const [previewExpression, setPreviewExpression] = useState<string | null>(null);
  const [openExpression, setOpenExpression] = useState<string | null>(null);
  const [addingExpression, setAddingExpression] = useState(false);
  const [talkImportFor, setTalkImportFor] = useState<string | null>(null);
  const [pendingExpression, setPendingExpression] = useState<{ id: string; name: string; refs: string[] } | null>(null);

  if (!snapshot) return null;
  const project = snapshot.project;
  const allCharacters = Object.values(project.characters).sort((a, b) => a.id.localeCompare(b.id));
  const query = search.trim().toLowerCase();
  const characters = query
    ? allCharacters.filter((character) =>
        `${character.display_name} ${character.id}`.toLowerCase().includes(query),
      )
    : allCharacters;
  const currentId = selectedId && project.characters[selectedId]
    ? selectedId
    : characters[0]?.id ?? allCharacters[0]?.id ?? null;
  const current = currentId ? project.characters[currentId] : undefined;
  const [pendingDelete, setPendingDelete] = useState<{ id: string; refs: string[] } | null>(null);
  const appearedScenes = current
    ? Object.values(project.scenes)
        .filter((scene) =>
          scene.steps.some(
            (step) =>
              ("character" in step && step.character === current.id) ||
              ("speaker" in step && step.speaker === current.id),
          ),
        )
        .map((scene) => ({ id: scene.id, title: scene.title || scene.id }))
    : [];

  useEffect(() => {
    setPreviewExpression(null);
    setOpenExpression(null);
    setAddingExpression(false);
  }, [currentId]);

  function update(id: string, change: (character: Character) => Character) {
    mutateProject((project) => ({
      ...project,
      characters: {
        ...project.characters,
        [id]: change(project.characters[id]),
      },
    }));
  }

  function addCharacter() {
    const base = "character";
    let id = base;
    let index = 2;
    while (project.characters[id]) id = `${base}_${index++}`;
    const character: Character = {
      id,
      display_name: t("characters.newCharacter"),
      name_color: undefined,
      expressions: {},
    };
    mutateProject((project) => ({
      ...project,
      characters: { ...project.characters, [id]: character },
    }));
    onSelect(id);
  }

  function removeCharacter(id: string, force: boolean) {
    const references = characterReferences(project, id);
    if (references.length > 0 && !force) {
      setPendingDelete({ id, refs: references });
      return;
    }
    setPendingDelete(null);
    mutateProject((project) => {
      const characters = { ...project.characters };
      delete characters[id];
      return { ...project, characters };
    });
    onSelect(null);
  }

  function setExpression(id: string, name: string, path: string) {
    update(id, (character) => ({
      ...character,
      expressions: { ...character.expressions, [name]: path },
    }));
  }

  function renameExpression(id: string, from: string, to: string) {
    if (!to || from === to) return;
    if (project.characters[id]?.expressions[to] !== undefined) return;
    update(id, (character) => {
      const entries = Object.entries(character.expressions).map(([name, path]) =>
        name === from ? [to, path] : [name, path],
      );
      const talk = character.talk ? { ...character.talk } : undefined;
      if (talk && from in talk) {
        talk[to] = talk[from];
        delete talk[from];
      }
      return { ...character, expressions: Object.fromEntries(entries), talk };
    });
  }

  function removeExpression(id: string, name: string) {
    update(id, (character) => {
      const expressions = { ...character.expressions };
      delete expressions[name];
      const talk = character.talk ? { ...character.talk } : undefined;
      if (talk) delete talk[name];
      return { ...character, expressions, talk };
    });
    setOpenExpression((value) => (value === name ? null : value));
    setPendingExpression(null);
  }

  function askRemoveExpression(id: string, name: string) {
    const refs = expressionReferences(project, id, name).map(formatExpressionReference);
    setPendingExpression({ id, name, refs });
  }

  function setTalk(id: string, expression: string, path: string) {
    update(id, (character) => {
      const talk = { ...(character.talk ?? {}) };
      if (path) talk[expression] = path;
      else delete talk[expression];
      return { ...character, talk: Object.keys(talk).length ? talk : undefined };
    });
  }

  async function refreshAssetsAndTalk(expression: string, asset: string) {
    setTalk(current!.id, expression, asset);
    setTalkImportFor(null);
    const assets = await api.assetsList();
    const latest = useEditor.getState().snapshot;
    if (latest) useEditor.setState({ snapshot: { ...latest, assets } });
    window.dispatchEvent(new Event("vn-assets-changed"));
  }

  return (
    <section className={`characters${hideList ? " embedded" : ""}`}>
      {!hideList && <aside className="panel list character-list">
        <div className="row spread">
          <h2>{t("characters.title")}</h2>
          <button className="small" onClick={addCharacter}>{t("characters.add")}</button>
        </div>
        {characters.length === 0 ? (
          <p className="muted">{t("characters.addFirst")}</p>
        ) : (
          <ul>
            {characters.map((character) => (
              <li key={character.id}>
                <button className={`scene ${character.id === currentId ? "active" : ""}`} onClick={() => onSelect(character.id)}>
                  <span>{character.display_name}</span>
                  <span className="muted">{character.id}</span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </aside>}

      <section className="panel grow character-detail">
        {!current ? (
          <p className="muted">{t("characters.select")}</p>
        ) : (
          <>
            <div className="row spread">
              <h2>{current.display_name}</h2>
              <button className="danger small strong" onClick={() => removeCharacter(current.id, false)}>{t("characters.delete")}</button>
            </div>
            {appearedScenes.length > 0 && (
              <div className="character-reach-banner" data-testid="character-reach-banner">
                {t("characters.reachBanner")}
              </div>
            )}
            <div className="form character-head-fields">
              <label>
                {t("characters.displayName")}
                <input value={current.display_name} onChange={(event) => update(current.id, (character) => ({ ...character, display_name: event.target.value }))} />
              </label>
              <div className="name-colour-field">
                <label>
                  {t("characters.nameColour")}
                  {current.name_color != null ? (
                    <input type="color" value={current.name_color} onChange={(event) => update(current.id, (character) => ({ ...character, name_color: event.target.value }))} />
                  ) : (
                    <span className="muted name-colour-unset">{t("characters.noColour")}</span>
                  )}
                </label>
                {current.name_color != null ? (
                  <button
                    type="button"
                    className="small"
                    onClick={() => update(current.id, (character) => ({ ...character, name_color: undefined }))}
                  >
                    {t("characters.clearColour")}
                  </button>
                ) : (
                  <button
                    type="button"
                    className="small"
                    onClick={() => update(current.id, (character) => ({ ...character, name_color: "#e8eefc" }))}
                  >
                    {t("characters.useColour")}
                  </button>
                )}
              </div>
            </div>

            <div className="character-appears" data-testid="character-appears">
              <span className="muted">{t("characters.appearsInTitle")}</span>
              {appearedScenes.length > 0 ? (
                <div className="appearance-cards">
                  {appearedScenes.map((scene) => (
                    <button
                      type="button"
                      key={scene.id}
                      className="appearance-card"
                      onClick={() => {
                        useEditor.getState().selectScene(scene.id);
                        useEditor.getState().setSceneView("editor");
                        useEditor.getState().setTab("scenes");
                      }}
                    >
                      {scene.title}
                    </button>
                  ))}
                </div>
              ) : (
                <span className="muted">{t("characters.notUsed")}</span>
              )}
            </div>
            <div className="character-body">
              <div>
                <h3>{t("characters.expressions")}</h3>
                <div className="emotions-grid">
                  {Object.entries(current.expressions).map(([name, path]) => (
                    <button
                      type="button"
                      key={name}
                      className={`emotion-tile${openExpression === name ? " active" : ""}`}
                      data-testid={`emotion-${name}`}
                      aria-expanded={openExpression === name}
                      onClick={() => setOpenExpression((value) => (value === name ? null : name))}
                    >
                      <ExpressionThumb path={path} />
                      <span>{name}</span>
                    </button>
                  ))}
                </div>
                {openExpression && current.expressions[openExpression] !== undefined && (
                  <div className="expressions">
                  <div className="expression-card" key={openExpression} data-testid={`emotion-editor-${openExpression}`}>
                    <AssetPicker
                      label={t("characters.imageFor", { name: openExpression })}
                      kind="image"
                      assets={snapshot.assets}
                      value={current.expressions[openExpression]}
                      field={`expressions.${openExpression}`}
                      onChange={(next) => {
                        if (next) setExpression(current.id, openExpression, next);
                      }}
                      hideLabel
                    />
                    <label>
                      {t("characters.expressionPlaceholder")}
                      <ExpressionName
                        key={openExpression}
                        name={openExpression}
                        onRename={(next) => {
                          if (current.expressions[next] !== undefined) return;
                          renameExpression(current.id, openExpression, next);
                          setOpenExpression(next);
                        }}
                      />
                    </label>
                    <label title={t("characters.talkHint")}>
                      {t("characters.talk")}
                      <select
                        title={t("characters.talkHint")}
                        aria-label={t("characters.talkFor", { name: openExpression })}
                        value={current.talk?.[openExpression] ?? ""}
                        onChange={(event) => setTalk(current.id, openExpression, event.target.value)}
                      >
                        <option value="">{t("characters.noTalk")}</option>
                        {snapshot.assets.filter((asset) => asset.kind === "animation").map((asset) => (
                          <option key={asset.path} value={asset.path}>{asset.path.split("/").pop()}</option>
                        ))}
                      </select>
                    </label>
                    {current.talk?.[openExpression] && (
                      <AnimatedImage asset={current.talk[openExpression]} className="talk-preview" />
                    )}
                    <div className="row emotion-editor-actions">
                      <button type="button" className="small" onClick={() => setTalkImportFor(openExpression)}>{t("characters.newTalk")}</button>
                      <button type="button" className="small danger" onClick={() => askRemoveExpression(current.id, openExpression)}>{t("characters.removeExpression")}</button>
                    </div>
                  </div>
                  </div>
                )}
                {addingExpression ? (
                  <ExpressionAdder
                    onAdd={(name, path) => {
                      const slug = uniqueSlug(name, Object.keys(current.expressions), "character");
                      setExpression(current.id, slug, path);
                      setOpenExpression(slug);
                      setAddingExpression(false);
                    }}
                    assets={snapshot.assets}
                  />
                ) : (
                  <button
                    type="button"
                    className="small add-expression-toggle"
                    data-testid="add-expression-toggle"
                    onClick={() => setAddingExpression(true)}
                  >
                    {t("characters.addExpression")}
                  </button>
                )}
                {pendingDelete?.id === current.id && (
                  <div className="reference-warning">
                    <p data-testid="delete-used-count">{tp("characters.usedInPlaces", pendingDelete.refs.length)}</p>
                    <button className="danger strong" onClick={() => removeCharacter(current.id, true)}>{t("characters.deleteAnyway")}</button>
                    <button onClick={() => setPendingDelete(null)}>{t("characters.keep")}</button>
                  </div>
                )}
              </div>
              <div>
                <h3>{t("characters.preview")}</h3>
                {Object.keys(current.expressions).length > 0 && (
                  <label className="preview-expression">
                    {t("assets.previewExpression")}
                    <select
                      value={
                        previewExpression && current.expressions[previewExpression] !== undefined
                          ? previewExpression
                          : Object.keys(current.expressions)[0]
                      }
                      onChange={(event) => setPreviewExpression(event.target.value)}
                    >
                      {Object.keys(current.expressions).map((name) => (
                        <option key={name} value={name}>{name}</option>
                      ))}
                    </select>
                  </label>
                )}
                <Sprite
                  path={
                    previewExpression && current.expressions[previewExpression] !== undefined
                      ? current.expressions[previewExpression]
                      : Object.values(current.expressions)[0]
                  }
                />
              </div>
            </div>
            {talkImportFor && current && (
              <AnimationImportDialog
                suggestLoop
                onClose={() => setTalkImportFor(null)}
                onImported={(result) => void refreshAssetsAndTalk(talkImportFor, result.asset)}
              />
            )}
          </>
        )}
      </section>
      {pendingExpression && (
        <div className="modal" role="presentation">
          <div
            className="panel"
            role="dialog"
            aria-modal="true"
            aria-label={t("characters.removeExpressionTitle", { name: pendingExpression.name })}
            data-testid="expression-remove-dialog"
          >
            <h3>{t("characters.removeExpressionTitle", { name: pendingExpression.name })}</h3>
            {pendingExpression.refs.length > 0 ? (
              <>
                <p>
                  {t("characters.expressionInUse", {
                    count: tp("assets.referenceCount", pendingExpression.refs.length),
                  })}
                </p>
                <p>{t("characters.usedBy")}</p>
                <ul>{pendingExpression.refs.map((ref) => <li key={ref}>{ref}</li>)}</ul>
              </>
            ) : (
              <p>{t("characters.expressionUnused")}</p>
            )}
            <div className="row">
              {pendingExpression.refs.length === 0 && (
                <button
                  className="danger strong"
                  data-testid="expression-remove-confirm"
                  onClick={() => removeExpression(pendingExpression.id, pendingExpression.name)}
                >
                  {t("common.remove")}
                </button>
              )}
              <button data-testid="expression-remove-close" onClick={() => setPendingExpression(null)}>
                {pendingExpression.refs.length > 0 ? t("common.close") : t("common.cancel")}
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ExpressionAdder({
  assets,
  onAdd,
}: {
  assets: AssetEntry[];
  onAdd: (name: string, path: string) => void;
}) {
  const [name, setName] = useState("");
  const [path, setPath] = useState("");
  return (
    <div className="row add-expression">
      <input
        placeholder={t("characters.expressionPlaceholder")}
        value={name}
        onChange={(event) => setName(event.target.value)}
        aria-label={t("characters.newExpressionName")}
      />
      <AssetPicker
        label={t("characters.newExpressionImage")}
        kind="image"
        assets={assets}
        value={path || null}
        onChange={(next) => setPath(next ?? "")}
      />
      <button
        className="small"
        disabled={!name || !path}
        onClick={() => {
          onAdd(name, path);
          setName("");
          setPath("");
        }}
      >
        {t("characters.addExpression")}
      </button>
    </div>
  );
}
