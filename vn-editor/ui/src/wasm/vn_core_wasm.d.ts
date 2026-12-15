/* tslint:disable */
/* eslint-disable */

/**
 * Core info hint for a raw animated GIF (`animated_gif_hint`), as JSON Issue.
 */
export function animated_gif_hint(path: string, frames: number): string;

/**
 * Parse rich text leniently into runs, controls, tags, plain text and
 * diagnostics with source spans. Always returns JSON for the editor.
 */
export function parse_rich_text(text: string): string;

/**
 * Resolve transition patches (JSON array of project Transition objects/nulls)
 * and an optional theme default patch via core `transitions::resolve`.
 */
export function resolve_transition(patches_json: string, theme_default_json: string): string;

/**
 * Theme transitions category patch (or the insert fallback: theme show with
 * built-in fade 200 only when there is no theme); JSON project Transition.
 */
export function transition_theme_patch(theme_json: string, category: string): string;

/**
 * Validate an animation sidecar; `dims_json` is `[[w,h], ...]` or empty.
 */
export function validate_animation_sidecar(path: string, json: string, dims_json: string): string;

/**
 * Validate a wire `Project` (`{meta, characters, scenes}`) against asset paths.
 */
export function validate_project(project_json: string, assets: string[]): string;

/**
 * Validate rich text: `choice` rejects timing control tags; `font_choices`
 * are extra player-choice ids allowed in `{font=...}`.
 */
export function validate_rich_text(text: string, choice: boolean, font_choices: string[]): string;

/**
 * Validate `theme.json` text (`""` or `"null"` means no theme) against assets.
 */
export function validate_theme(theme_json: string, assets: string[]): string;

/**
 * Validate present fields of a project transition patch in a context
 * (scene/background/show/hide/move/expression/insert).
 */
export function validate_transition(patch_json: string, context: string): string;

/**
 * Visual state at a step for the editor's still preview (see `spec/editor`).
 */
export function visual_state_at(project_json: string, scene: string, step_index: number): string;

export type InitInput = RequestInfo | URL | Response | BufferSource | WebAssembly.Module;

export interface InitOutput {
    readonly memory: WebAssembly.Memory;
    readonly animated_gif_hint: (a: number, b: number, c: number) => [number, number];
    readonly parse_rich_text: (a: number, b: number) => [number, number];
    readonly resolve_transition: (a: number, b: number, c: number, d: number) => [number, number];
    readonly transition_theme_patch: (a: number, b: number, c: number, d: number) => [number, number];
    readonly validate_animation_sidecar: (a: number, b: number, c: number, d: number, e: number, f: number) => [number, number];
    readonly validate_project: (a: number, b: number, c: number, d: number) => [number, number];
    readonly validate_rich_text: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly validate_theme: (a: number, b: number, c: number, d: number) => [number, number];
    readonly validate_transition: (a: number, b: number, c: number, d: number) => [number, number];
    readonly visual_state_at: (a: number, b: number, c: number, d: number, e: number) => [number, number];
    readonly __wbindgen_malloc: (a: number, b: number) => number;
    readonly __wbindgen_realloc: (a: number, b: number, c: number, d: number) => number;
    readonly __wbindgen_free: (a: number, b: number, c: number) => void;
    readonly __wbindgen_externrefs: WebAssembly.Table;
    readonly __externref_table_alloc: () => number;
    readonly __externref_drop_slice: (a: number, b: number) => void;
    readonly __wbindgen_start: () => void;
}

export type SyncInitInput = BufferSource | WebAssembly.Module;

/**
 * Instantiates the given `module`, which can either be bytes or
 * a precompiled `WebAssembly.Module`.
 *
 * @param {{ module: SyncInitInput }} module - Passing `SyncInitInput` directly is deprecated.
 *
 * @returns {InitOutput}
 */
export function initSync(module: { module: SyncInitInput } | SyncInitInput): InitOutput;

/**
 * If `module_or_path` is {RequestInfo} or {URL}, makes a request and
 * for everything else, calls `WebAssembly.instantiate` directly.
 *
 * @param {{ module_or_path: InitInput | Promise<InitInput> }} module_or_path - Passing `InitInput` directly is deprecated.
 *
 * @returns {Promise<InitOutput>}
 */
export default function __wbg_init (module_or_path?: { module_or_path: InitInput | Promise<InitInput> } | InitInput | Promise<InitInput>): Promise<InitOutput>;
