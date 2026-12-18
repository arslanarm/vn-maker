import { createContext } from "react";

/** Where preview errors portal to so every editor banner stacks in one column. */
export const BannerSlotContext = createContext<HTMLElement | null>(null);
