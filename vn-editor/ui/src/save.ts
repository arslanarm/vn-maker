import { physicalLetter } from "./visual/formatKeys";

export function saveDisabled(saving: boolean, dirty: boolean): boolean {
  return saving || !dirty;
}

export function isSaveShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey"> & { code?: string; altKey?: boolean }): boolean {
  // AltGr comes as Ctrl+Alt: it types a letter («ś» in Polish).
  return (event.ctrlKey || event.metaKey) && !event.altKey && physicalLetter(event) === "s";
}
