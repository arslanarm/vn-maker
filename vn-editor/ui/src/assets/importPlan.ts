import { fileKind, type FileKind } from "./fileKind";

/** The Library's import (#9efjegsa): what each chosen file is taken for, and
 * whether it can go into the project as that. */
export type ImportKind = Exclude<FileKind, "other">;
export const IMPORT_KINDS: readonly ImportKind[] = ["image", "audio", "font", "licence"];

export interface ImportFile {
  name: string;
  /** What it is imported as; null while no type fits and none was chosen. */
  kind: ImportKind | null;
  /** The licence that lay next to this font. */
  licence?: string | null;
  /** The host's words about a file it can't take (a damaged font). */
  refused?: string | null;
}

/** Why a file stays behind, for the words `assets.why.*`. */
export type ImportRefusal = "image" | "audio" | "font" | "licence" | "font_as_licence" | "licence_alone" | "font_needs_licence" | "unknown";

/** The endings the host copies into a project. */
const TAKES: Record<ImportKind, RegExp> = {
  image: /\.(png|jpe?g|webp|gif)$/i,
  audio: /\.(ogg|mp3|wav)$/i,
  font: /\.(ttf|otf)$/i,
  licence: /\.(txt|md)$/i,
};

/** The type a file gets on its own, as on the shelf. */
export function guessImportKind(name: string): ImportKind | null {
  const kind = fileKind({ name });
  return kind === "other" ? null : kind;
}

export function needsLicence(files: readonly ImportFile[]): boolean {
  return files.some((file) => file.kind === "font" && TAKES.font.test(file.name));
}

/** `chosen`: licences picked in their own field; they are for every font. */
export function importRefusal(file: ImportFile, files: readonly ImportFile[], chosen: number): ImportRefusal | null {
  if (!file.kind) return "unknown";
  if (!TAKES[file.kind].test(file.name)) return file.kind === "licence" && fileKind({ name: file.name }) === "font" ? "font_as_licence" : file.kind;
  if (file.kind === "licence") return needsLicence(files) ? null : "licence_alone";
  if (file.kind !== "font") return null;
  const listed = files.some((other) => other.kind === "licence" && TAKES.licence.test(other.name));
  return file.licence || chosen > 0 || listed ? null : "font_needs_licence";
}

/** How many files go in: a licence goes with its font and is not counted. */
export function importCount(files: readonly ImportFile[], chosen: number): number {
  return files.filter((file) => file.kind !== "licence" && !file.refused && !importRefusal(file, files, chosen)).length;
}
