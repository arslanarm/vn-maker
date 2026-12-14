import init, { visual_state_at } from "../wasm/vn_core_wasm.js";
import type { Project } from "../gen/Project";

export interface VisualStateAt {
  scene: string;
  step: number;
  visual: {
    background?: string | null;
    sprites: Record<string, { expression: string; position: "left" | "center" | "right" | { x: number }; asset?: string | null }>;
    sprite_order?: string[];
    camera?: { zoom: number; x: number; y: number };
  };
  line: {
    speaker?: string | null;
    speaker_name?: string | null;
    name_color?: string | null;
    text: string;
    presentation?: string | null;
    caption_style?: string | null;
    runs?: import("../rich/rich-text").RichRun[];
  } | null;
  captionStyle?: Record<string, unknown> | null;
  choice: { text: string; target: string; runs?: import("../rich/rich-text").RichRun[] }[];
  assumed: string[];
  finished: boolean;
}

let ready: Promise<unknown> | null = null;

export async function visualStateAt(project: Project, scene: string, stepIndex: number): Promise<VisualStateAt> {
  if (!ready) ready = init();
  await ready;
  const value = JSON.parse(visual_state_at(JSON.stringify(project), scene, stepIndex)) as VisualStateAt | { error: string };
  if (value && typeof value === "object" && "error" in value) throw new Error(value.error);
  return value as VisualStateAt;
}
