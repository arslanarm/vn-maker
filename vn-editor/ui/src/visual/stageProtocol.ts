/** Editor-side protocol helpers for the Editor v2 stage (R2). */

export const STAGE_PROTOCOL = {
  visualQuery: 1,
  textOverlay: 1,
  livePatch: 1,
  storyElements: 1,
} as const;

export interface StageCapabilities {
  visualQuery: number;
  textOverlay: number;
  livePatch: number;
  storyElements: number;
  switchProject: boolean;
}

export function parseStageCapabilities(data: unknown): StageCapabilities | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  if (record.type !== "vn-preview-capabilities") return null;
  const num = (key: string) => (typeof record[key] === "number" && Number.isFinite(record[key]) ? Number(record[key]) : 0);
  return {
    visualQuery: num("visual_query"),
    textOverlay: num("text_overlay"),
    livePatch: num("live_patch"),
    storyElements: num("story_elements"),
    switchProject: Boolean(record.swap_project),
  };
}

/** An old template without the R2 flags keeps the still + panel fallback. */
export function supportsStageEditing(caps: StageCapabilities | null): boolean {
  return Boolean(caps && caps.visualQuery >= 1 && caps.textOverlay >= 1 && caps.livePatch >= 1 && caps.storyElements >= 1);
}

export function buildTextQuery(seq: number, hideText: boolean) {
  return { type: "vn-preview-visual", seq, op: "text", hide_text: hideText };
}

export interface TypedLivePatch {
  theme?: Record<string, unknown>;
  sprites?: Record<string, { x?: number; y?: number; scale?: number }>;
}

export function buildLivePatchMessage(seq: number, patch: TypedLivePatch) {
  return { type: "vn-preview-live-patch", seq, patch };
}

export interface LivePatchAck {
  seq: number;
  ok: boolean;
  revision?: number;
  frameMs?: number;
  error?: string;
}

export function parseLivePatchAck(data: unknown): LivePatchAck | null {
  if (!data || typeof data !== "object") return null;
  const record = data as Record<string, unknown>;
  if (record.type !== "vn-preview-live-result" || typeof record.seq !== "number") return null;
  return {
    seq: record.seq,
    ok: typeof record.error !== "string" || record.error.length === 0,
    revision: typeof record.revision === "number" ? record.revision : undefined,
    frameMs: typeof record.frame_ms === "number" ? record.frame_ms : undefined,
    error: typeof record.error === "string" ? record.error : undefined,
  };
}
