import { useEditor } from "../store";
import { createPreviewCache } from "./preview-cache";

export type { PreviewCache } from "./preview-cache";
export { createPreviewCache } from "./preview-cache";

export const previewCache = createPreviewCache((path) =>
  useEditor.getState().api.assetPreview(path),
);
export const previewFor = previewCache.get;
export const invalidatePreview = previewCache.invalidate;
export const invalidateAllPreviews = previewCache.clear;
