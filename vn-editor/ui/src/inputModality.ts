/** Tracks whether the last input was a pointer or the keyboard. The editor
 * hides mouse focus rings (notably on <select>, which browsers keep
 * :focus-visible after a click) and brings them back on the next key. */
export function initInputModality(doc: Document = document): () => void {
  const root = doc.documentElement;
  const onPointer = () => root.classList.add("pointer-input");
  const onKey = (event: KeyboardEvent) => {
    if (["Tab", "ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Home", "End", "PageUp", "PageDown"].includes(event.key)) {
      root.classList.remove("pointer-input");
    }
  };
  doc.addEventListener("pointerdown", onPointer, true);
  doc.addEventListener("keydown", onKey, true);
  return () => {
    doc.removeEventListener("pointerdown", onPointer, true);
    doc.removeEventListener("keydown", onKey, true);
  };
}
