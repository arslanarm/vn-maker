/** The player's own fonts for the editor's text field. The player sends bytes
 * (the editor's CSP allows no font URL from it); each font is sent once and kept
 * by its name and content hash. */

import type { StageClient } from "./stageProtocol";
import type { StageFontFaces } from "./stageText";

/** Larger fonts are not copied into the editor. Same limit as the player's
 * `MAX_STAGE_FONT_BYTES`. */
export const MAX_STAGE_FONT_BYTES = 16 * 1024 * 1024;

/** Used when a font is too large, missing or broken: typing still works, only
 * the letters differ from the game until the field closes. */
export const STAGE_FALLBACK_FONT = 'system-ui, -apple-system, "Segoe UI", sans-serif';

/** Adds one face to the page; returns how to take it out again. */
export type RegisterFace = (
  family: string,
  bytes: ArrayBuffer,
  descriptors: { weight: string; style: string },
) => Promise<() => void>;

const registerInDocument: RegisterFace = async (family, bytes, descriptors) => {
  const face = new FontFace(family, bytes, descriptors);
  await face.load();
  document.fonts.add(face);
  return () => document.fonts.delete(face);
};

const FACES = [
  ["regular", { weight: "400", style: "normal" }],
  ["bold", { weight: "700", style: "normal" }],
  ["italic", { weight: "400", style: "italic" }],
  ["bold_italic", { weight: "700", style: "italic" }],
] as const;

type FontSource = Pick<StageClient, "font">;

/** One per editor window: it outlives preview reloads, so pass the client of the
 * preview on screen to every call. */
export class StageFonts {
  private files = new Map<string, { hash: string; bytes: ArrayBuffer }>();
  /** By the role's file names; `content` also tells whether the files changed. */
  private families = new Map<string, { content: string; family: Promise<string>; drop: () => void }>();
  private serial = 0;

  constructor(private register: RegisterFace = registerInDocument) {}

  /** CSS `font-family` for a role's faces, loaded and ready to measure. */
  async family(client: FontSource, faces: StageFontFaces): Promise<string> {
    const files = await Promise.all(
      FACES.map(([face]) => (faces[face] ? this.file(client, faces[face]) : Promise.resolve(null))),
    );
    if (!files[0]) return STAGE_FALLBACK_FONT;
    // The browser goes down the family list letter by letter, as the player does.
    const others = await Promise.all((faces.fallbacks ?? []).map((file) => this.file(client, file)));
    const name = JSON.stringify([...FACES.map(([face]) => faces[face]), ...(faces.fallbacks ?? [])]);
    const content = [...files, ...others].map((file) => file?.hash ?? "").join("|");
    const known = this.families.get(name);
    if (known?.content === content) return known.family;
    known?.drop();
    this.serial += 1;
    const id = `vn-stage-${this.serial}`;
    const registered: Array<() => void> = [];
    let dropped = false;
    const load = async () => {
      for (const [index, [face, descriptors]] of FACES.entries()) {
        const file = files[index];
        if (!file) continue;
        try {
          const remove = await this.register(id, file.bytes, descriptors);
          if (dropped) remove();
          else registered.push(remove);
        } catch {
          // A broken bold or italic is faked by the browser from the regular.
          if (face === "regular") return STAGE_FALLBACK_FONT;
        }
      }
      const names = [id];
      for (const [index, file] of others.entries()) {
        if (!file) continue;
        try {
          const remove = await this.register(`${id}-${index}`, file.bytes, { weight: "400", style: "normal" });
          if (dropped) remove();
          else registered.push(remove);
          names.push(`${id}-${index}`);
        } catch {
          // The letters it has come from the editor's own font.
        }
      }
      return [...names, STAGE_FALLBACK_FONT].join(", ");
    };
    const entry = {
      content,
      family: load(),
      drop: () => {
        dropped = true;
        for (const remove of registered) remove();
      },
    };
    this.families.set(name, entry);
    return entry.family;
  }

  private async file(client: FontSource, name: string) {
    const known = this.files.get(name);
    // No answer may be a busy player that answers late, not a refused font:
    // ask once more (a refusal comes back at once again) (#mvp9fef8).
    const answer = (await client.font(name, known?.hash)) ?? (await client.font(name, known?.hash));
    if (!answer) return null;
    if (!answer.bytes) return known?.hash === answer.hash ? known : null;
    if (answer.bytes.byteLength > MAX_STAGE_FONT_BYTES) return null;
    const file = { hash: answer.hash, bytes: answer.bytes };
    this.files.set(name, file);
    return file;
  }
}
