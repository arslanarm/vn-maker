/** The Latin letter of a shortcut: the typed key, or its physical code when
 * the keyboard layout is not Latin (for example ru Ctrl+И has code KeyB). */
export function physicalLetter(event: { key: string; code?: string }): string | null {
  const typed = event.key.toLowerCase();
  if (/^[a-z]$/.test(typed)) return typed;
  const match = /^Key([A-Z])$/.exec(event.code ?? "");
  return match ? match[1].toLowerCase() : null;
}

/** Ctrl/Cmd + B, I or U formats the selected words; nothing else does. */
export function formatFlagKey(event: {
  key: string;
  code?: string;
  ctrlKey?: boolean;
  metaKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  isComposing?: boolean;
}): "b" | "i" | "u" | null {
  if (event.isComposing) return null;
  if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return null;
  const key = physicalLetter(event);
  return key === "b" || key === "i" || key === "u" ? key : null;
}
