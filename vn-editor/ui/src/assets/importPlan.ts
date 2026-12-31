import { fileKind, type FileKind } from "./fileKind";

/** The Library's import (#9efjegsa): what each chosen file is taken for, and
 * whether it can go into the project as that. */
export type ImportKind = Exclude<FileKind, "other">;
export const IMPORT_KINDS: readonly ImportKind[] = ["image", "audio", "font", "licence"];

export interface ImportFile {
  name: string;
  /** What it is imported as; null while no type fits and none was chosen. */
  kind: ImportKind | null;
  /** Where it lies on the disk; a browser doesn't tell. */
  path?: string;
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

const isFont = (file: ImportFile) => file.kind === "font" && !file.refused && TAKES.font.test(file.name);
const isLicence = (file: ImportFile) => file.kind === "licence" && TAKES.licence.test(file.name);

/** The licences that go in with a font. Those of the list are for the fonts that
 * have none next to them; when every font has one, they go in beside it, so that no
 * chosen licence is lost. */
export function licencesOf<F extends ImportFile>(font: F, files: readonly F[]): { listed: F[]; found: string | null } {
  if (!isFont(font)) return { listed: [], found: null };
  const listed = files.filter(isLicence);
  const own = (file: ImportFile) => (file.licence && !listed.some(({ path }) => path === file.licence) ? file.licence : null);
  const found = own(font);
  return { listed: found && files.some((file) => isFont(file) && !own(file)) ? [] : listed, found };
}

/** The fonts a licence of the list is for. */
export function fontsOf<F extends ImportFile>(licence: F, files: readonly F[]): F[] {
  return files.filter((file) => licencesOf(file, files).listed.includes(licence));
}

export function importRefusal(file: ImportFile, files: readonly ImportFile[]): ImportRefusal | null {
  if (!file.kind) return "unknown";
  if (!TAKES[file.kind].test(file.name)) return file.kind === "licence" && fileKind({ name: file.name }) === "font" ? "font_as_licence" : file.kind;
  if (file.kind === "licence") return fontsOf(file, files).length > 0 ? null : "licence_alone";
  if (file.kind !== "font" || file.refused) return null;
  const { listed, found } = licencesOf(file, files);
  return found || listed.length > 0 ? null : "font_needs_licence";
}

/** How many files go in: a licence goes with its font and is not counted. */
export function importCount(files: readonly ImportFile[]): number {
  return files.filter((file) => file.kind !== "licence" && !file.refused && !importRefusal(file, files)).length;
}
