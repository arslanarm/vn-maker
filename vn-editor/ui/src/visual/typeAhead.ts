/**
 * Keys typed between Enter on the stage and the moment the next line's field
 * can take them (#hjnmsegm). The field opens only after the player has
 * measured the new line and its fonts are laid out; until then focus was on
 * nothing and the keys were lost («Mira saw it first.» → «ira saw it first.»).
 *
 * Enter puts the focus, at once, in a hidden box that holds what is typed
 * (letters in any script and from input methods, Enter, Backspace); the next
 * line's field replays it at its caret and takes the focus.
 */

export type HeldKey = { kind: "text"; text: string } | { kind: "enter"; shift: boolean } | { kind: "backspace" };

type KeyLike = Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey" | "isComposing">;

/** A key pressed in the holding box that the box itself can't keep: Enter
 * (a next line) and Backspace with nothing held since (the letter before).
 * Null for everything else: letters go into the box, shortcuts pass. */
export function heldKey(event: KeyLike, boxEmpty: boolean): HeldKey | null {
  if (event.isComposing || event.ctrlKey || event.metaKey || event.altKey) return null;
  if (event.key === "Enter") return { kind: "enter", shift: event.shiftKey };
  if (event.key === "Backspace" && boxEmpty) return { kind: "backspace" };
  return null;
}

/** Held keys with the letters of a row joined, as they will be replayed. */
export function joinHeld(keys: readonly HeldKey[]): HeldKey[] {
  const out: HeldKey[] = [];
  for (const key of keys) {
    if (key.kind === "text" && key.text === "") continue;
    const last = out[out.length - 1];
    if (key.kind === "text" && last?.kind === "text") out[out.length - 1] = { kind: "text", text: last.text + key.text };
    else out.push(key);
  }
  return out;
}

/** Holding lasts at most this long: if no field takes the keys by then the
 * box gives the focus back (what was held still waits for the field). */
const HOLD_MS = 5000;

class TypeAhead {
  private keys: HeldKey[] = [];
  private box: HTMLTextAreaElement | null = null;
  private timer: number | undefined;

  private readonly onKey = (event: KeyboardEvent) => {
    const box = this.box;
    if (!box) return;
    const key = heldKey(event, box.value === "");
    if (!key) return;
    event.preventDefault();
    event.stopPropagation();
    this.flush();
    this.keys.push(key);
  };

  /** The letters in the box, in order before what comes next. */
  private flush() {
    if (!this.box || this.box.value === "") return;
    this.keys.push({ kind: "text", text: this.box.value.replace(/\r?\n/g, " ") });
    this.box.value = "";
  }

  /** Start holding: the hidden box takes the focus now. Still holding: keep
   * what is held. `first` comes before anything typed later: keys left from
   * a replay. */
  start(first: readonly HeldKey[] = [], label = ""): void {
    if (this.box) {
      this.flush();
      this.keys = [...first, ...this.keys];
      return;
    }
    this.keys = [...first];
    const box = document.createElement("textarea");
    box.className = "stage-type-ahead";
    box.setAttribute("data-testid", "stage-type-ahead");
    box.setAttribute("aria-label", label);
    box.tabIndex = -1;
    box.addEventListener("keydown", this.onKey);
    document.body.appendChild(box);
    box.focus({ preventScroll: true });
    this.box = box;
    this.timer = window.setTimeout(() => this.release(), HOLD_MS);
  }

  /** Stop holding: what was typed is kept for `take`. */
  release(): void {
    const box = this.box;
    if (!box) return;
    this.flush();
    window.clearTimeout(this.timer);
    this.box = null;
    box.removeEventListener("keydown", this.onKey);
    box.remove();
  }

  /** The held keys for the field that opens now; holding stops. */
  take(): HeldKey[] {
    this.release();
    const keys = joinHeld(this.keys);
    this.keys = [];
    return keys;
  }

  get holding(): boolean {
    return this.box !== null;
  }
}

/** One for the stage: only one line field opens at a time. */
export const typeAhead = new TypeAhead();
