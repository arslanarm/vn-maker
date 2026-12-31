// The editor's window is not a browser: no menu with "Reload" and "Back", and
// no key that loads the page again and closes the project (#j8aj5np9).
//
// Plain JavaScript for two readers: the host puts it into every frame of its
// windows, the preview's too (src-tauri/src/lib.rs), and main.tsx loads it for
// the editor in a browser.
(() => {
  /** Its menu has Cut, Copy and Paste, and nothing about the page. */
  const typedIn = (/** @type {EventTarget | null} */ target) => {
    if (!(target instanceof Element)) return false;
    const field = target.closest("input, textarea");
    if (!field) return target instanceof HTMLElement && target.isContentEditable;
    if (field.matches(":disabled, [readonly]")) return false;
    return field.matches("textarea") || /^(text|search|number|url|email|tel|password)$/.test(/** @type {HTMLInputElement} */ (field).type);
  };
  const reloads = (/** @type {KeyboardEvent} */ event) =>
    event.key === "F5" || event.key === "BrowserRefresh"
    || ((event.ctrlKey || event.metaKey) && !event.altKey && (event.code === "KeyR" || event.key.toLowerCase() === "r"));

  // Only the browser's own answer is taken away: the editor's menus and the
  // game's F5 (quick save) get their events as before.
  window.addEventListener("contextmenu", (event) => {
    if (!typedIn(event.target)) event.preventDefault();
  }, true);
  window.addEventListener("keydown", (event) => {
    if (reloads(event)) event.preventDefault();
  }, true);
})();
