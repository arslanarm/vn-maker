/** What a file from the computer is for a game: the shelf, the stage and the
 * Library's import all ask here (#9efjegsa). */
export type FileKind = "image" | "audio" | "font" | "licence" | "other";

/** A file as a drag shows it: a browser knows only the type until the drop,
 * the desktop app knows only the path. */
export interface DraggedFile {
  name?: string;
  type?: string;
}

const ENDINGS: Record<Exclude<FileKind, "other">, RegExp> = {
  image: /\.(png|jpe?g|webp|gif)$/i,
  // The host refuses FLAC and says why; it is still a sound.
  audio: /\.(ogg|wav|mp3|flac)$/i,
  font: /\.(ttf|otf|ttc|woff2?)$/i,
  licence: /\.(txt|md)$/i,
};
const TYPES: Record<"image" | "audio", Set<string>> = {
  image: new Set(["image/png", "image/jpeg", "image/webp", "image/gif"]),
  audio: new Set(["audio/ogg", "audio/wav", "audio/x-wav", "audio/wave", "audio/mpeg", "audio/mp3", "audio/flac", "audio/x-flac", "video/ogg", "application/ogg"]),
};

export function fileKind(file: DraggedFile): FileKind {
  if (file.name) {
    for (const [kind, ending] of Object.entries(ENDINGS)) if (ending.test(file.name)) return kind as FileKind;
    return "other";
  }
  const type = (file.type ?? "").toLowerCase();
  if (TYPES.image.has(type)) return "image";
  return TYPES.audio.has(type) ? "audio" : "other";
}
