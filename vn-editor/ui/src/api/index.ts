import { mockApi, mockAssetText, mockSavedProject } from "./mock";
import { tauriApi } from "./real";
import type { EditorApi } from "./types";

const inTauri = "__TAURI_INTERNALS__" in window;
const forcedMock = new URLSearchParams(window.location.search).get("mock") === "1";

export const api: EditorApi =
  inTauri && !forcedMock ? tauriApi : mockApi;

if (api === mockApi) {
  (
    window as unknown as { __VN_MOCK_ASSET_TEXT__?: (path: string) => string | null }
  ).__VN_MOCK_ASSET_TEXT__ = mockAssetText;
  (
    window as unknown as { __VN_MOCK_SAVED_PROJECT__?: () => unknown }
  ).__VN_MOCK_SAVED_PROJECT__ = mockSavedProject;
}

export type { EditorApi } from "./types";
