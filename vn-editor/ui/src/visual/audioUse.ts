import type { AssetEntry } from "../api/types";
import type { Project } from "../gen/Project";

export type AudioUse = "music" | "sound";

/** From this length on, a file is offered as music. */
export const MUSIC_FROM_MS = 20_000;

/** Whether the shelf offers a file as music or as a sound: a guess the artist
 * can overrule in the tile's menu. A file the story already plays stays what it
 * is there, however long it is. */
export function audioUse(project: Project, asset: Pick<AssetEntry, "path" | "length_ms">): AudioUse {
  const plays = (type: AudioUse) =>
    Object.values(project.scenes).some((scene) => scene?.steps.some((step) => step.type === type && step.asset === asset.path));
  if (/(^|\/|_)(music|bgm)/i.test(asset.path) || plays("music")) return "music";
  if (plays("sound")) return "sound";
  return (asset.length_ms ?? 0) >= MUSIC_FROM_MS ? "music" : "sound";
}
