/** What the stage, the panel and the shelf share while a scene is edited, and
 * the edits they make. One edit is one undo step. */
import { create } from "zustand";
import type { AssetSource } from "../api/types";
import { t } from "../i18n";
import { useEditor } from "../store";
import { getSceneStepIndex, setSceneStepIndex } from "../v2/stage";
import type { StageClient } from "./stageProtocol";
import type { FormatState } from "./StageFormat";
import type { TextFieldApi } from "./StageTextField";
import {
  dropOnMoment,
  placeCharacter,
  placeInsert,
  placementAt,
  type SceneEdit,
  type ShelfItem,
} from "./storyElements";
import { boxAt, newCharacterBox, type Placement, type SpriteBox } from "./storyPlacement";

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
}

interface StageSession {
  client: StageClient | null;
  /** `pending` until the player answers; `still` for an old player template. */
  mode: "pending" | "live" | "still";
  /** The player measures answers on their buttons; without it an answer is
   * typed in the editor's own box and no answer is checked for fit. */
  choiceText: boolean;
  characters: Record<string, StageCharacter>;
  /** A drag in progress: the panel shows its numbers before they are written. */
  dragged: { character: string; place: Placement } | null;
  shelfDrag: ShelfDrag | null;
  /** Set by the stage: where the dragged item would land, null outside it. */
  dropPlace: Placement | null;
  /** The line being typed on the stage, for the panel's formatting controls. */
  textField: { api: TextFieldApi; state: FormatState; wait: number; words: boolean; x: number } | null;
  /** A note under the stage that offers Undo. */
  note: { text: string; action?: { label: string; run: () => void } } | null;
  /** Answers of the choice on the stage whose words spill over their button,
   * as the player measured them (`choiceKey`). Null: nothing measured. */
  unfit: { choice: string; answers: number[] } | null;
  /** The line (step id) whose words are open as text in the panel: the stage
   * can't type it, or the author asked for it. */
  lineText: string | null;
  /** A line just added (step id): the stage selects it and starts typing
   * there once the player shows it (QA F11). */
  typeNew: string | null;
}

export const useStage = create<StageSession>(() => ({
  client: null,
  mode: "pending",
  choiceText: false,
  characters: {},
  dragged: null,
  shelfDrag: null,
  dropPlace: null,
  textField: null,
  note: null,
  unfit: null,
  lineText: null,
  typeNew: null,
}));

/** Says what was just removed, with Undo. */
export function undoNote(text: string) {
  useStage.setState({ note: { text, action: { label: t("shell.undo"), run: () => useEditor.getState().undo() } } });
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

const project = () => useEditor.getState().snapshot?.project;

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

export async function moveInsert(insert: string, position: { x: number; y: number }): Promise<void> {
  const data = project();
  if (!data) return;
  const done = commit((sceneId, stepIndex) => placeInsert(data, sceneId, stepIndex, insert, position));
  if (done) await useStage.getState().client?.patch({ inserts: { [insert]: position } });
}

export function addFromShelf(item: ShelfItem, place: Placement): void {
  const data = project();
  if (!data) return;
  const done = commit((sceneId, stepIndex) => dropOnMoment(data, sceneId, stepIndex, item, place));
  if (done && item.kind === "character") {
    useEditor.getState().setVisualSelectedId(`game.sprite.${item.character}`);
  }
}

/** Copy files into the project, then put them on this moment: a picture
 * becomes the background, a sound plays. The desktop app gives paths. */
export async function importOntoStage(files: Array<File | string>, place: Placement): Promise<void> {
  const ofKind = (pattern: RegExp) => files.filter((file) => pattern.test(typeof file === "string" ? file : file.name));
  const groups = { image: ofKind(/\.(png|jpe?g|webp)$/i), audio: ofKind(/\.(ogg|wav|mp3|flac)$/i) };
  const { api } = useEditor.getState();
  for (const kind of ["image", "audio"] as const) {
    if (groups[kind].length === 0) continue;
    const sources = await Promise.all(
      groups[kind].map(async (file): Promise<AssetSource> =>
        typeof file === "string"
          ? { kind: "path", path: file }
          : { kind: "bytes", name: file.name, bytes: Array.from(new Uint8Array(await file.arrayBuffer())) }),
    );
    const report = await api.assetsImport({ kind, sources });
    if (report.errors.length > 0) throw report.errors[0];
    await useEditor.getState().refreshAssets();
    // Several pictures at once: they are all in the shelf, the first is shown.
    const added = kind === "image" ? report.imported.slice(0, 1) : report.imported;
    for (const asset of added) {
      addFromShelf({ kind: kind === "image" ? "background" : "sound", asset }, place);
    }
  }
}
