import { create } from "zustand";
import type { ThemeFontRole } from "./project/fontLicence";

export interface AddFontRequest {
  /** The font is for this whole role. */
  role: ThemeFontRole;
  /** A font of the project whose licence nobody knows: only that is asked. */
  font?: string;
}

/** The window "Add your own font" (`components/AddFontDialog`), or none. */
export const useAddFont = create<{ request: AddFontRequest | null }>(() => ({ request: null }));

export function askForFont(request: AddFontRequest): void {
  useAddFont.setState({ request });
}

export function closeAddFont(): void {
  useAddFont.setState({ request: null });
}
