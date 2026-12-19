import { physicalLetter } from "./visual/formatKeys";

export function saveDisabled(saving: boolean, dirty: boolean): boolean {
  return saving || !dirty;
}

export function isSaveShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey"> & { code?: string }): boolean {
  return (event.ctrlKey || event.metaKey) && physicalLetter(event) === "s";
}
