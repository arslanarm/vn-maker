/** Ctrl/Cmd + B, I or U formats the selected words; nothing else does. */
export function formatFlagKey(event: {
  key: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
}): "b" | "i" | "u" | null {
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null;
  const key = event.key.toLowerCase();
  return key === "b" || key === "i" || key === "u" ? key : null;
}
