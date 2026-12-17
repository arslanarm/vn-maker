import type { Scene } from "../gen/Scene";

/** First picture that represents a scene on the Map: background, then an
 * insert image, then the first character expression as a placeholder. */
export function scenePictureAsset(scene: Scene): string | null {
  for (const step of scene.steps) {
    if (step.type === "background" && step.asset) return step.asset;
    if (step.type === "insert_show" && step.asset) return step.asset;
  }
  return null;
}
