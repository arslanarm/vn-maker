import { api } from "./api";
import { createEditorStore } from "./state/editor";

export const useEditor = createEditorStore(api);
