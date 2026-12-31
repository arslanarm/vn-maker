import { assetDisplayName } from "../project/assetNames";

/** What files dropped from the computer onto the stage become. One file works
 * like a drop from the shelf; several go to the shelf, and those that look like
 * characters also onto the stage. */

export type FileKind = "image" | "audio" | "other";

/** A file as a drag shows it: a browser knows only the type until the drop,
 * the desktop app knows only the path. */
export interface DraggedFile {
  name?: string;
  type?: string;
}

const IMAGE = /\.(png|jpe?g|webp)$/i;
const AUDIO = /\.(ogg|wav|mp3|flac)$/i;
const IMAGE_TYPES = new Set(["image/png", "image/jpeg", "image/webp"]);
const AUDIO_TYPES = new Set(["audio/ogg", "audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/flac", "audio/x-flac", "video/ogg", "application/ogg"]);

export function fileKind(file: DraggedFile): FileKind {
  if (file.name) {
    if (IMAGE.test(file.name)) return "image";
    if (AUDIO.test(file.name)) return "audio";
    return "other";
  }
  const type = (file.type ?? "").toLowerCase();
  if (IMAGE_TYPES.has(type)) return "image";
  if (AUDIO_TYPES.has(type)) return "audio";
  return "other";
}

export type FilePlan =
  /** Nothing in the drop can go into a game. */
  | { kind: "none" }
  /** One picture: the background or a character, as a shelf picture would be. */
  | { kind: "picture" }
  /** One sound: plays in this moment. */
  | { kind: "sound"; name: string | null }
  /** Several files: they go to the shelf. `pictures`: there are pictures, and
   * those of characters come onto the stage as well. */
  | { kind: "import"; count: number; pictures: boolean };

export function planFileDrop(files: DraggedFile[]): FilePlan {
  const usable = files.filter((file) => fileKind(file) !== "other");
  if (usable.length === 0) return { kind: "none" };
  if (usable.length > 1) return { kind: "import", count: usable.length, pictures: usable.some((file) => fileKind(file) === "image") };
  const [file] = usable;
  if (fileKind(file) === "image") return { kind: "picture" };
  return { kind: "sound", name: file.name ? baseName(file.name) : null };
}

/** `C:\sounds\door_close.ogg` → `door close`, as its tile will say. */
export function baseName(path: string): string {
  return assetDisplayName(path.replace(/\\/g, "/"));
}
