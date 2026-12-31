import init, { lead_ins_differ, visual_state_at } from "../wasm/vn_core_wasm.js";
import type { Project } from "../gen/Project";

export interface VisualStateAt {
  scene: string;
  step: number;
  visual: {
    background?: string | null;
    sprites: Record<string, { expression: string; position: "left" | "center" | "right" | { x: number }; asset?: string | null }>;
    sprite_order?: string[];
    camera?: { zoom: number; x: number; y: number };
    effects?: { blur: number; dim: number; tint?: string | null; tint_strength: number; desaturate: number };
    inserts?: Record<string, {
      insert: string;
      asset?: string | null;
      character?: string | null;
      expression?: string | null;
      position: { x: number; y: number };
      width: number;
      height?: number | null;
      style: string;
      z: number;
    }>;
    insert_order?: string[];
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
  insertStyles?: Record<string, unknown> | null;
  animations?: Record<string, {
    frames: string[];
    delays_ms?: number[] | null;
    fps?: number | null;
    mode: "loop" | "once" | "ping_pong";
    loop_start: number;
    rest_frame?: number | null;
    frame_count: number;
  }>;
  talkMap?: Record<string, Record<string, string>>;
  hotspotNav?: { left?: string | null; right?: string | null; up?: string | null; down?: string | null } | null;
  hotspots?: Array<{
    id: string; tooltip?: string | null; cursor?: string; once?: boolean; required?: boolean;
    area?: { kind: "rect"; x: number; y: number; w: number; h: number } | { kind: "polygon"; points: Array<{ x: number; y: number }> } | null;
    target?: { kind: string; character?: string; insert?: string } | null;
  }>;
  choice: { text: string; target: string; runs?: import("../rich/rich-text").RichRun[] }[];
  /** Number of every shown answer among all answers of the choice (those
   * hidden by a condition are not in `choice`). */
  choice_options?: number[];
  /** With `allAnswers`: the numbers among `choice_options` that their condition
   * hides from the player at this moment. */
  hidden_options?: number[];
  assumed: string[];
  finished: boolean;
}

let ready: Promise<unknown> | null = null;

/** `leadIn`: the scenes leading into `scene`, oldest first (`leadInChain`);
 * the scene opens on the stage they leave. Empty: a clean stage. `allAnswers`:
 * the editing frame, where a choice shows every answer (`editing_state_from`). */
export async function visualStateAt(project: Project, scene: string, stepIndex: number, leadIn: string[] = [], allAnswers = false): Promise<VisualStateAt> {
  if (!ready) ready = init();
  await ready;
  const value = JSON.parse(visual_state_at(JSON.stringify(project), scene, stepIndex, leadIn, allAnswers)) as VisualStateAt | { error: string };
  if (value && typeof value === "object" && "error" in value) throw new Error(value.error);
  return value as VisualStateAt;
}

/** Whether the step looks different (background, characters) after the ways in
 * (`leadInChains`). One call for all of them: a scene may have many. */
export async function leadInsDiffer(project: Project, scene: string, stepIndex: number, chains: string[][]): Promise<boolean> {
  if (chains.length < 2) return false;
  if (!ready) ready = init();
  await ready;
  return JSON.parse(lead_ins_differ(JSON.stringify(project), scene, stepIndex, JSON.stringify(chains))) === true;
}
