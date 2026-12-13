export function saveDisabled(saving: boolean, dirty: boolean): boolean {
  return saving || !dirty;
}

export function isSaveShortcut(event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey">): boolean {
  return (event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s";
}
