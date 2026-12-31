/** What the stage, the panel and the shelf share while a scene is edited, and
 * the edits they make. One edit is one undo step. */
import { audioUse, type AudioUse } from "./audioUse";
import type { TypeAsk } from "./stageAsk";
import { create } from "zustand";
import type { AssetSource } from "../api/types";
import { t, tp } from "../i18n";
import { assetDisplayName } from "../project/assetNames";
import { characterName, groupMoments, groupSceneMoments, momentForStep, stepForMoment } from "../scene/moments";
import { useEditor } from "../store";
import { getSceneExitSelected, getSceneStepIndex, setScenePanel, setSceneExitSelected, setSceneStepIndex } from "../v2/stage";
import { hotspotList, useHotspotEdit } from "../scene/hotspot-edit";
import { keepSelectedStep, takenOffStage } from "./selectedStep";
import type { StageClient } from "./stageProtocol";
import type { EffectTarget } from "./effectTarget";
import type { CameraValues } from "./cameraFrame";
import type { FormatState } from "./StageFormat";
import { playerLeadInVersion, setPlayerLeadInVersion } from "./playerLeadInSupport";
import { playerLeadIn } from "../scene/leadIn";
import type { TextFieldApi } from "./StageTextField";
import {
  dropOnMoment,
  placeCharacter,
  placeInsert,
  placementAt,
  placeWithoutPointing,
  type SceneEdit,
  type ShelfItem,
  removeCarried,
} from "./storyElements";
import { setInFront } from "./inFront";
import { answerInNote } from "./stageChoices";
import { boxAt, newCharacterBox, USUAL_PLACE, type Placement, type SpriteBox } from "./storyPlacement";
import { characterForPicture, chosenUse, guessPictureUse, pictureName, siblingPictures, type OfferedPicture, type PictureUse } from "./pictureUse";
import { uniqueSlug } from "../project/slug";
import { shapeOfPicture } from "./pictureShape";
import { fileKind } from "../assets/fileKind";
import { planFileDrop } from "./fileDrop";

export interface StageCharacter {
  box: SpriteBox;
  expression: string;
}

interface ShelfDrag {
  item: ShelfItem;
  /** Picture of the item; its natural size gives the character's shape. */
  image: string | null;
  aspect: number;
  x: number;
  y: number;
  alt: boolean;
  /** Shift held: a picture takes its other use. */
  shift: boolean;
  /** What a picture would be by itself, once its shape is read. */
  guess: PictureUse | null;
}

interface StageSession {
  client: StageClient | null;
  /** `pending` until the player answers; `still` for an old player template. */
  mode: "pending" | "live" | "still";
  /** The player measures answers on their buttons; without it an answer is
   * typed in the editor's own box and no answer is checked for fit. */
  choiceText: boolean;
  captionText: boolean;
  characters: Record<string, StageCharacter>;
  /** A drag in progress: the panel shows its numbers before they are written. */
  dragged: { character: string; place: Placement } | null;
  shelfDrag: ShelfDrag | null;
  /** Set by the stage: where the dragged item would land, null outside it. */
  dropPlace: Placement | null;
  /** The line being typed on the stage, for the panel's formatting controls. */
  textField: { api: TextFieldApi; state: FormatState; wait: number; words: boolean; x: number } | null;
  /** Width over height of the stage. */
  stageAspect: number;
  /** A character just made from a picture: the panel puts the cursor in its name. */
  madeCharacter: string | null;
  /** The other pictures of a character just made from one of them, offered in
   * its panel until it is closed or another character or moment is selected. */
  offer: { character: string; sceneId: string; moment: number; pictures: OfferedPicture[] } | null;
  /** A note under the stage that offers Undo. A text that names something the
   * author may rename is a function, read each time the note is drawn. */
  note: { text: string | (() => string); title?: string; action?: { label: string; run: () => void } } | null;
  /** Answers of the choice on the stage whose words spill over their button,
   * as the player measured them (`choiceKey`), and whether all of them together
   * are too long for the screen (`crowded`). Null: nothing measured. */
  unfit: { choice: string; answers: number[]; crowded: boolean } | null;
  /** The line (step id) whose words are open as text in the panel: the stage
   * can't type it, or the author asked for it. */
  lineText: string | null;
  /** Why the stage sent the line there (null: the author asked for it). */
  lineTextReason: "tags" | "pages" | "font" | "place" | null;
  /** Where the panel's text box puts the cursor (in the source), when the line
   * moved there while it was being typed; null: at the start (QA C1). */
  lineTextCaret: number | null;
  /** The line whose name was clicked: the panel highlights who says it. */
  speakerOf: string | null;
  /** A line just added (step id): the stage selects it and starts typing
   * there once the player shows it (QA F11). */
  typeNew: string | null;
  /** "Show me" in the tutorial: the stage starts typing this once it shows it (QA M1). */
  typeAsk: TypeAsk | null;
  /** The effect opened from a moment chip (frame 08): the stage shows it with
   * a scrub bar and the panel edits it. */
  effect: EffectTarget | null;
  /** The player can show an effect part-way (`effect_scrub`). */
  effectScrub: boolean;
  /** The player can show a scene change part-way (`scene_transition_scrub`). */
  sceneScrub: boolean;
  /** Stills open on the stage the scenes leading in left: the player's
   * `still_lead_in` version, 0 without it. */
  stillLeadIn: number;
  /** The preview's player knows `keep_layer` (`sprite_layer`); null until one
   * has answered. Every preview has the same templates, so this stays. */
  keepsLayers: boolean | null;
  /** Theme gates the previews' player is behind on (`olderPlayer`). */
  themeGatesBehind: Record<string, number>;
  /** A camera chip: `aim` shows the whole picture with the frame on it,
   * `watch` shows the move from the scrub bar. */
  cameraView: "aim" | "watch";
  /** The frame being dragged, before it is written. */
  cameraDraft: CameraValues | null;
  /** The shelf's open tab. Kept here, not in the shelf, because a selection
   * that goes away (Undo of a new character) swaps one shelf for another. */
  shelfTab: ShelfTab;
}

export type ShelfTab = "pictures" | "characters" | "sound";

export const useStage = create<StageSession>(() => ({
  client: null,
  mode: "pending",
  choiceText: false,
  captionText: false,
  characters: {},
  dragged: null,
  shelfDrag: null,
  dropPlace: null,
  textField: null,
  stageAspect: 16 / 9,
  madeCharacter: null,
  offer: null,
  note: null,
  unfit: null,
  lineText: null,
  lineTextReason: null,
  lineTextCaret: null,
  speakerOf: null,
  typeNew: null,
  typeAsk: null,
  effect: null,
  effectScrub: false,
  sceneScrub: false,
  stillLeadIn: 0,
  keepsLayers: null,
  themeGatesBehind: {},
  cameraView: "aim",
  cameraDraft: null,
  shelfTab: "pictures",
}));

// What is selected always exists: every change of the open scene goes through
// here (edits, Undo, Redo, another project). An edit that wants another step or
// thing selected sets it right after.
useEditor.subscribe((state, before) => {
  const steps = state.sceneId ? state.snapshot?.project.scenes[state.sceneId]?.steps : undefined;
  if (!steps) return;
  if (state.sceneId !== before.sceneId) {
    // The scene's own first moment is selected once it is shown (SceneEditor).
    if (getSceneStepIndex() >= steps.length) setSceneStepIndex(Math.max(0, steps.length - 1));
    return;
  }
  const sceneId = state.sceneId!;
  const project = state.snapshot!.project;
  const oldProject = before.snapshot?.project;
  const old = oldProject?.scenes[sceneId];
  if (!oldProject || !old || old === project.scenes[sceneId]) return;
  const exit = getSceneExitSelected();
  const index = getSceneStepIndex();
  if (old.steps !== steps) setSceneStepIndex(keepSelectedStep(old.steps, index, steps));
  const selected = state.visualSelectedId;
  if (takenOffStage(selected, { project: oldProject, sceneId, stepIndex: index, exit }, { project, sceneId, stepIndex: getSceneStepIndex(), exit })) {
    state.setVisualSelectedId(null);
  }
  // A zone is selected by its place in the step's list.
  const zone = useHotspotEdit.getState();
  if (zone.stepId && zone.index !== null) {
    const count = (of: typeof steps) => hotspotList(of.find((step) => step.id === zone.stepId), zone.path).length;
    if (count(old.steps) > zone.index && count(steps) <= zone.index) zone.select(zone.stepId, zone.path, null);
  }
});

// The editor store asks whether "Play from here" may send a lead-in.
useStage.subscribe((state) => setPlayerLeadInVersion(state.stillLeadIn));

/** Open a chip's effect: its moment is selected and nothing on the stage is. */
export function openEffect(effect: EffectTarget | null) {
  if (effect) useEditor.getState().setVisualSelectedId(null);
  useStage.setState({ effect, cameraView: "aim", cameraDraft: null });
}

/** Where «Открыть» on a scene chip's note goes: that scene's "Scene ends"
 * chip (on its last moment), or its ending (where an answer's own transition
 * is set). */
export type SceneOpen = "sceneOut" | "ending" | { step: string };

let pendingOpen: { sceneId: string; open: SceneOpen } | null = null;

/** The scene's ending in the panel, with its card selected on the strip, so
 * the stage, the panel and Enter all act on the ending however it was
 * opened (its link, Problems → Fix, «Открыть»). */
export function openEnding(sceneId: string) {
  useEditor.getState().setVisualSelectedId(null);
  const scene = project()?.scenes[sceneId];
  if (scene) {
    const moments = groupSceneMoments(scene.steps, scene.exit);
    const last = moments.length - 1;
    if (last >= 0) {
      setSceneStepIndex(stepForMoment(moments, last));
      setSceneExitSelected(Boolean(moments[last].exitOnly));
    }
  }
  setScenePanel("exit");
}

function applyOpen(sceneId: string, open: SceneOpen) {
  if (open === "ending") {
    openEffect(null);
    openEnding(sceneId);
    return;
  }
  const scene = project()?.scenes[sceneId];
  if (!scene) return;
  const moments = groupSceneMoments(scene.steps, scene.exit);
  const last = moments.length - 1;
  if (last < 0) return;
  setScenePanel(null);
  if (typeof open === "object") {
    openEffect(null);
    setSceneExitSelected(false);
    setSceneStepIndex(Math.max(0, scene.steps.findIndex((step) => step.id === open.step)));
    return;
  }
  setSceneStepIndex(stepForMoment(moments, last));
  setSceneExitSelected(Boolean(moments[last].exitOnly));
  openEffect({ stepId: sceneId, kind: "sceneOut" });
}

/** Open `open` in scene `sceneId`, switching scenes first if needed. */
export function openInScene(sceneId: string, open: SceneOpen) {
  const editor = useEditor.getState();
  if (editor.sceneId === sceneId) {
    applyOpen(sceneId, open);
    return;
  }
  // The scene's own selection resets once it is shown (Shell); the
  // request waits for that.
  pendingOpen = { sceneId, open };
  editor.selectScene(sceneId);
}

/** Another project: only what the previews' player has said about itself stays
 * (the templates are the same). */
export function resetStageSession() {
  pendingOpen = null;
  const { keepsLayers, themeGatesBehind, effectScrub, sceneScrub, stillLeadIn } = useStage.getState();
  useStage.setState({ ...useStage.getInitialState(), keepsLayers, themeGatesBehind, effectScrub, sceneScrub, stillLeadIn }, true);
}

/** Called once a scene is shown: finish an `openInScene` that waited for it. */
export function takePendingOpen(sceneId: string | null) {
  if (!pendingOpen || pendingOpen.sceneId !== sceneId) return;
  const { open } = pendingOpen;
  pendingOpen = null;
  applyOpen(sceneId, open);
}

/** Says what was just removed, with Undo. */
export function undoNote(text: string | (() => string), title?: string) {
  useStage.setState({ note: { text, title, action: { label: t("shell.undo"), run: () => useEditor.getState().undo() } } });
}

/** Says which answer was removed, by its words; one without words by its
 * number in the choice (not its place on the stage). */
export function answerRemovedNote(text: string, index: number) {
  const words = answerInNote(text);
  if (words) undoNote(t("stage.answerRemovedNamed", { text: words.text }), words.full);
  else undoNote(t("stage.answerRemovedNumber", { number: index + 1 }));
}

function commit(make: (sceneId: string, stepIndex: number) => SceneEdit | null): boolean {
  const { sceneId, mutateProject } = useEditor.getState();
  if (!sceneId) return false;
  const edit = make(sceneId, getSceneStepIndex());
  if (!edit) return false;
  mutateProject(() => edit.project);
  setSceneStepIndex(edit.stepIndex);
  return true;
}

/** "Remove from the stage" for a character who stayed from the scene before. */
export function removeCarriedCharacter(character: string) {
  const data = project();
  if (data) commit((scene, stepIndex) => removeCarried(data, scene, stepIndex, character));
}

const project = () => useEditor.getState().snapshot?.project;
const library = () => useEditor.getState().snapshot?.assets ?? [];

/** The character as it stands in the project right now. The stage's own answer
 * can be a frame or two older than the last edit. */
export function currentCharacter(character: string): StageCharacter | null {
  const { sceneId } = useEditor.getState();
  const data = project();
  if (!sceneId || !data) return null;
  const place = placementAt(data, sceneId, getSceneStepIndex(), character);
  const known = useStage.getState().characters[character];
  if (known) return place ? { ...known, box: boxAt(known.box, place) } : known;
  if (!place) return null;
  // No live player: size and feet are those of the whole picture.
  const steps = data.scenes[sceneId]?.steps.slice(0, getSceneStepIndex() + 1) ?? [];
  const last = steps.filter((step) => step.type === "show" && step.character === character).pop();
  return {
    box: newCharacterBox(place, 0.5, 16 / 9, { background: null, zoom: 1 }),
    expression: last?.type === "show" ? last.expression : "",
  };
}

/** Resolves once the player has drawn it: only then are its answers current. */
export async function moveCharacter(character: string, place: Placement): Promise<void> {
  const data = project();
  const current = currentCharacter(character);
  if (!data || !current) return;
  const done = commit((sceneId, stepIndex) =>
    placeCharacter(data, sceneId, stepIndex, character, current.expression, place),
  );
  if (done) await useStage.getState().client?.patch({ sprites: { [character]: place } });
}

/** «Поверх остальных» in the character's panel: one undo step. */
export function putInFront(character: string, inFront: boolean) {
  const data = project();
  const current = currentCharacter(character);
  if (!data || !current) return;
  commit((sceneId, stepIndex) =>
    setInFront(data, sceneId, stepIndex, character, inFront, { expression: current.expression, place: current.box.placement }),
  );
}

export async function moveInsert(insert: string, position: { x: number; y: number }): Promise<void> {
  const data = project();
  if (!data) return;
  const done = commit((sceneId, stepIndex) => placeInsert(data, sceneId, stepIndex, insert, position));
  if (done) await useStage.getState().client?.patch({ inserts: { [insert]: position } });
}

/** A character was just made from this picture: the panel puts the cursor in
 * the name and offers the character's other pictures. */
function newCharacter(character: string, asset: string) {
  const pictures = siblingPictures(project()!, library(), asset);
  const { sceneId } = useEditor.getState();
  useStage.setState({
    madeCharacter: character,
    offer: sceneId && pictures.length > 0 ? { character, sceneId, moment: currentMoment(), pictures } : null,
  });
}

/** Puts a shelf item on this moment. Says which character came in, if one did.
 * `place` is null when nobody pointed at one: see `placeWithoutPointing`. */
export function addFromShelf(item: ShelfItem, place: Placement | null): { character: string | null } | null {
  const data = project();
  if (!data) return null;
  const made = item.kind === "picture" && item.use === "character" ? characterForPicture(data, item.asset, library()) : null;
  const character = item.kind === "character" ? item.character : made?.character ?? null;
  const done = commit((sceneId, stepIndex) => {
    const leadIn = playerLeadIn(data, sceneId, playerLeadInVersion());
    const at = place ?? (character ? placeWithoutPointing(data, sceneId, stepIndex, character, leadIn) : USUAL_PLACE);
    return dropOnMoment(data, sceneId, stepIndex, item, at, library());
  });
  if (!done) return null;
  if (made?.created && item.kind === "picture") newCharacter(made.character, item.asset);
  if (character) useEditor.getState().setVisualSelectedId(`game.sprite.${character}`);
  if (item.kind === "sound" || item.kind === "music") soundNote(item.kind, item.asset);
  return { character };
}

/** A sound can't be seen on the stage, so say where it went. */
function soundNote(kind: AudioUse, asset: string) {
  undoNote(t(kind === "music" ? "stage.note.music" : "stage.note.sound", { name: assetDisplayName(asset), moment: currentMoment() + 1 }));
}

/** The moment the stage shows, counted from 0. */
export function currentMoment(): number {
  const { sceneId } = useEditor.getState();
  const steps = (sceneId && project()?.scenes[sceneId]?.steps) || [];
  return momentForStep(groupMoments(steps), getSceneStepIndex());
}

export function renameCharacter(character: string, name: string) {
  useEditor.getState().mutateProject((data) => {
    const before = data.characters[character];
    if (!before || before.display_name === name) return data;
    return { ...data, characters: { ...data.characters, [character]: { ...before, display_name: name } } };
  });
}

/** Adds pictures to a character as expressions, in one undo step. A name that
 * is taken gets a number. */
export function addExpressions(character: string, pictures: OfferedPicture[]) {
  if (pictures.length === 0) return;
  useEditor.getState().mutateProject((data) => {
    const before = data.characters[character];
    if (!before) return data;
    const expressions = { ...before.expressions };
    for (const { asset, expression } of pictures) {
      expressions[uniqueSlug(expression, Object.keys(expressions), "expression")] = asset;
    }
    return { ...data, characters: { ...data.characters, [character]: { ...before, expressions } } };
  });
}

/** What a picture is used for here: its own guess, or the other with Shift. */
export async function pictureUseOf(asset: string, shift: boolean, guess: PictureUse | null = null): Promise<PictureUse> {
  const known = guess ?? guessPictureUse(await shapeOfPicture(asset), useStage.getState().stageAspect);
  return chosenUse(known, shift);
}

/** Copies the pictures and sounds among the files into the project. */
async function importFiles(files: Array<File | string>, kinds: Array<"image" | "audio">): Promise<string[]> {
  const named = files.map((file) => ({ file, name: typeof file === "string" ? file : file.name }));
  const { api } = useEditor.getState();
  const imported: string[] = [];
  for (const kind of kinds) {
    const group = named.filter((entry) => fileKind(entry) === kind);
    if (group.length === 0) continue;
    const sources = await Promise.all(
      group.map(async ({ file }): Promise<AssetSource> =>
        typeof file === "string"
          ? { kind: "path", path: file }
          : { kind: "bytes", name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) }),
    );
    const report = await api.assetsImport({ kind, sources });
    if (report.errors.length > 0) throw report.errors[0];
    imported.push(...report.imported);
  }
  if (imported.length > 0) await useEditor.getState().refreshAssets();
  return imported;
}

/** A new character wearing the picture comes in at a free usual place and is
 * selected, so its name can be typed in the panel. */
export function characterFromPicture(asset: string): boolean {
  const known = project() && characterForPicture(project()!, asset, library()).created === null;
  const added = addFromShelf({ kind: "picture", asset, use: "character" }, null);
  if (!added?.character) return false;
  // One Undo takes back the character and its step together.
  if (!known) {
    const { character } = added;
    const moment = currentMoment() + 1;
    undoNote(() => t("stage.note.newCharacter", { name: characterName(project() ?? {}, character), moment }));
  }
  return true;
}

/** Pictures dropped on the Characters shelf: each one becomes a character. */
export async function importCharacters(files: Array<File | string>): Promise<void> {
  const pictures = await importFiles(files, ["image"]);
  if (pictures.length === 1) {
    characterFromPicture(pictures[0]);
    return;
  }
  const data = project();
  if (!data || pictures.length === 0) return;
  let next = data;
  for (const asset of pictures) {
    const { created } = characterForPicture(next, asset, library());
    if (created) next = { ...next, characters: { ...next.characters, [created.id]: created } };
  }
  if (next === data) return;
  useEditor.getState().mutateProject(() => next);
  undoNote(tp("stage.note.characters", pictures.length));
}

/** "Import" on the shelf: the files go to the shelf (and the Library), and a
 * note says how many (QA minor: no detour through the Library). */
export async function importToShelf(files: Array<File | string>): Promise<string[]> {
  const imported = await importFiles(files, ["image", "audio"]);
  if (imported.length > 0) useStage.setState({ note: { text: tp("stage.note.imported", imported.length) } });
  return imported;
}

/** Of several files dropped at once, those that look like characters come onto
 * this moment, in one undo step: the first where it was let go, the others at
 * free usual places. More pictures of one of them are offered as its
 * expressions, not made a second character. The rest stays on the shelf.
 * False: no character. */
async function placeCharacters(assets: string[], place: Placement | null): Promise<boolean> {
  const uses = await Promise.all(assets.map((asset) => (fileKind({ name: asset }) === "image" ? pictureUseOf(asset, false) : null)));
  const pictures = assets.filter((_, index) => uses[index] === "character");
  const { sceneId } = useEditor.getState();
  const before = project();
  if (!before || !sceneId || pictures.length === 0) return false;
  const leadIn = playerLeadIn(before, sceneId, playerLeadInVersion());
  const came: Array<{ character: string; asset: string; made: boolean }> = [];
  const whose = new Set<string>();
  const done = commit((scene, stepIndex) => {
    let edit: SceneEdit = { project: before, stepIndex };
    for (const asset of pictures) {
      const { who } = pictureName(asset, library());
      if (whose.has(who)) continue;
      whose.add(who);
      const { character, created } = characterForPicture(edit.project, asset, library());
      const at = (came.length === 0 && place) || placeWithoutPointing(edit.project, scene, edit.stepIndex, character, leadIn);
      const next = dropOnMoment(edit.project, scene, edit.stepIndex, { kind: "picture", asset, use: "character" }, at, library());
      if (!next) return null;
      edit = next;
      came.push({ character, asset, made: created !== null });
    }
    return edit;
  });
  if (!done) return false;
  const last = came[came.length - 1];
  if (last.made) newCharacter(last.character, last.asset);
  useEditor.getState().setVisualSelectedId(`game.sprite.${last.character}`);
  undoNote(() => t("stage.note.filesOnStage", {
    files: tp("assets.addedFiles", assets.length),
    names: came.map(({ character }) => characterName(project() ?? {}, character)).join(", "),
  }));
  return true;
}

/** Copy files into the project. One file then goes on this moment like a
 * shelf item; of several, only the characters. The desktop app gives paths. */
export async function importOntoStage(files: Array<File | string>, place: Placement | null, shift = false): Promise<void> {
  const named = files.map((file) => ({ file, name: typeof file === "string" ? file : file.name }));
  const plan = planFileDrop(named);
  if (plan.kind === "none") return;
  const imported = await importFiles(files, ["image", "audio"]);
  if (plan.kind === "import") {
    if (await placeCharacters(imported, place)) return;
    // An import can't be undone, so the note has no Undo.
    useStage.setState({ note: { text: tp("stage.note.imported", imported.length) } });
    return;
  }
  const [asset] = imported;
  if (!asset) return;
  if (plan.kind === "sound") {
    const entry = library().find((item) => item.path === asset);
    addFromShelf({ kind: audioUse(project()!, entry ?? { path: asset }), asset }, place);
    return;
  }
  const use = await pictureUseOf(asset, shift);
  const added = addFromShelf({ kind: "picture", asset, use }, place);
  if (!added) return;
  if (use === "background") undoNote(t("stage.note.background"));
  else undoNote(() => t("stage.note.character", { name: characterName(project() ?? {}, added.character) }));
}
