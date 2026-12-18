import type { AppError } from "../problems/present";
import type { AnimationInfo } from "../api/types";

export interface AnimationFrameUrls {
  info: AnimationInfo;
  urls: string[];
}

export function frameDelayMs(info: AnimationInfo, index: number): number {
  if (info.delays_ms && info.delays_ms[index] != null) return info.delays_ms[index];
  const fps = info.fps ?? (info.source.kind === "sequence" ? info.source.fps : undefined) ?? 12;
  return Math.max(10, Math.round(1000 / Math.max(1, fps)));
}

export function nextFrameIndex(info: AnimationInfo, index: number, direction: 1 | -1): { index: number; direction: 1 | -1 } {
  const count = Math.max(1, info.frame_count);
  if (count <= 1) return { index: 0, direction: 1 };
  if (info.mode === "once") {
    const last = info.rest_frame ?? count - 1;
    return { index: Math.min(count - 1, index + 1) >= last ? last : index + 1, direction: 1 };
  }
  if (info.mode === "ping_pong") {
    const low = Math.min(info.loop_start ?? 0, count - 1);
    const high = count - 1;
    if (direction === 1) {
      if (index >= high) return { index: Math.max(low, high - 1), direction: -1 };
      return { index: index + 1, direction: 1 };
    }
    if (index <= low) return { index: Math.min(high, low + 1), direction: 1 };
    return { index: index - 1, direction: -1 };
  }
  if (index + 1 >= count) return { index: Math.min(count - 1, info.loop_start ?? 0), direction: 1 };
  return { index: index + 1, direction: 1 };
}

export function restFrame(info: AnimationInfo): number {
  const count = Math.max(1, info.frame_count);
  if (info.mode === "once") return Math.min(count - 1, info.rest_frame ?? count - 1);
  return Math.min(count - 1, info.loop_start ?? 0);
}

export function initialFrame(info: AnimationInfo, reducedMotion: boolean): number {
  if (reducedMotion) return Math.min(Math.max(0, info.frame_count - 1), info.rest_frame ?? 0);
  if (info.mode === "once") return 0;
  return Math.min(Math.max(0, info.frame_count - 1), info.loop_start ?? 0);
}

export function estimateAnimationMemory(info: AnimationInfo): { width: number; height: number; megapixels: number; mb: number } {
  const width = Math.max(1, Math.floor(info.width * info.scale));
  const height = Math.max(1, Math.floor(info.height * info.scale));
  const pixels = width * height * Math.max(1, info.frame_count);
  return {
    width,
    height,
    megapixels: pixels / 1_000_000,
    mb: (pixels * 4) / (1024 * 1024),
  };
}

/** Structured animation-import error (`AppError` shape) for `ErrorNotice`. */
export function animationImportError(code: string, name: string, raw: string): AppError {
  return { code, params: { name }, path: name, raw };
}

export async function readImageBytes(bytes: number[], name: string): Promise<{ width: number; height: number; frameCount: number; mime: string }> {
  const data = new Uint8Array(bytes);
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  const mime = ext === "gif" ? "image/gif" : ext === "webp" ? "image/webp" : "image/png";
  const blob = new Blob([data], { type: mime });
  let width = 1;
  let height = 1;
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    await new Promise<void>((resolve, reject) => {
      image.onload = () => resolve();
      image.onerror = () => reject(animationImportError("asset.import.undecodable", name, "Image could not be decoded."));
      image.src = url;
    });
    width = image.naturalWidth || 1;
    height = image.naturalHeight || 1;
  } finally {
    URL.revokeObjectURL(url);
  }
  let frameCount = 1;
  const Decoder = (globalThis as unknown as { ImageDecoder?: new (init: { data: BufferSource; type: string }) => { tracks: { selectedTrack: { frameCount: number } | null }; close: () => void } }).ImageDecoder;
  if (Decoder && (ext === "gif" || ext === "webp" || ext === "png" || ext === "apng")) {
    try {
      const decoder = new Decoder({ data, type: mime });
      frameCount = Math.max(1, decoder.tracks.selectedTrack?.frameCount ?? 1);
      decoder.close();
    } catch {
      frameCount = 1;
    }
  }
  return { width, height, frameCount, mime };
}
