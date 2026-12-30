import { createContext } from "react";

/** Where preview errors portal to so every editor banner stacks in one column. */
export const BannerSlotContext = createContext<HTMLElement | null>(null);

/** A row of its own above the stage, for what stays true while the author works. */
export const StageNoteSlotContext = createContext<HTMLElement | null>(null);
