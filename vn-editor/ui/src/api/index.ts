import { mockApi } from "./mock";
import { tauriApi } from "./real";
import type { EditorApi } from "./types";

const inTauri = "__TAURI_INTERNALS__" in window;
const forcedMock = new URLSearchParams(window.location.search).get("mock") === "1";

export const api: EditorApi =
  inTauri && !forcedMock ? tauriApi : mockApi;

export type { EditorApi } from "./types";
