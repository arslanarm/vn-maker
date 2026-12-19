// Screens Content edits address the entry the artist sees, found again in the
// store's screens at the key or click (#n4dmst45). Undo writes the store at
// once, but the page draws the undone list only on its next render: after an
// undone add or delete, the drawn index may point at a neighbour.
import type { Screens } from "../gen/Screens";
import { rowNow } from "../theme/themeLists";
import { emptyScreens } from "./screens";

export type ContentList = "splash" | "help" | "credits" | "jukebox" | "achievements";

function entries(screens: Screens, list: ContentList): { id: string }[] {
  if (list === "jukebox") return screens.jukebox?.tracks ?? [];
  return (screens[list] as { id: string }[] | undefined) ?? [];
}

function children(screens: Screens, list: ContentList, parent: number): unknown[] {
  const entry = entries(screens, list)[parent] as { rows?: unknown[]; sections?: unknown[] } | undefined;
  if (!entry) return [];
  return (list === "help" ? entry.rows : entry.sections) ?? [];
}

/** Keys of rows without an id (help rows, credit blocks): content, and which
 * copy of that content it is. */
function contentKeys(rows: readonly unknown[]): string[] {
  const seen = new Map<string, number>();
  return rows.map((row) => {
    const text = JSON.stringify(row);
    const copy = seen.get(text) ?? 0;
    seen.set(text, copy + 1);
    return `${copy}:${text}`;
  });
}

/** Where the entry drawn at `index` is now (by its id); null once it is gone. */
export function entryNow(drawn: Screens, now: Screens, list: ContentList, index: number): number | null {
  return rowNow(
    entries(drawn, list).map((entry) => entry.id),
    entries(now, list).map((entry) => entry.id),
    index,
  );
}

/** Where a help row or credit block drawn at `parent`/`child` is now. */
export function childNow(
  drawn: Screens,
  now: Screens,
  list: "help" | "credits",
  parent: number,
  child: number,
): [number, number] | null {
  const parentNow = entryNow(drawn, now, list, parent);
  if (parentNow === null) return null;
  const drawnRows = children(drawn, list, parent);
  const nowRows = children(now, list, parentNow);
  const at = rowNow(contentKeys(drawnRows), contentKeys(nowRows), child);
  if (at !== null) return [parentNow, at];
  // The row's own text changed (typing, or an undone edit of it) but no row
  // came or went: it is still the row at this index.
  if (drawnRows.length === nowRows.length && child >= 0 && child < nowRows.length) return [parentNow, child];
  return null;
}

/** What each content action addresses: e = an entry index, c = a child index
 * of the entry before it. Other arguments pass through. */
const ACTIONS = {
  updateSplashEntry: ["splash", "e"],
  removeSplashEntry: ["splash", "e"],
  moveSplashEntry: ["splash", "ee"],
  updateHelpSection: ["help", "e"],
  removeHelpSection: ["help", "e"],
  moveHelpSection: ["help", "ee"],
  addHelpRow: ["help", "e"],
  updateHelpRow: ["help", "ec"],
  removeHelpRow: ["help", "ec"],
  moveHelpRow: ["help", "ecc"],
  updateCreditPage: ["credits", "e"],
  removeCreditPage: ["credits", "e"],
  moveCreditPage: ["credits", "ee"],
  addCreditBlock: ["credits", "e"],
  updateCreditBlock: ["credits", "ec"],
  removeCreditBlock: ["credits", "ec"],
  moveCreditBlock: ["credits", "ecc"],
  updateJukeboxTrack: ["jukebox", "e"],
  removeJukeboxTrack: ["jukebox", "e"],
  moveJukeboxTrack: ["jukebox", "ee"],
  updateAchievement: ["achievements", "e"],
  removeAchievement: ["achievements", "e"],
  moveAchievement: ["achievements", "ee"],
  renameAchievement: ["achievements", "e"],
} as const satisfies Record<string, readonly [ContentList, string]>;

export type ContentAction = keyof typeof ACTIONS;

/** The drawn call's index arguments, as they are in `now`; null when an entry
 * the call addresses is gone (the call then does nothing). */
export function contentArgsNow(
  action: ContentAction,
  args: readonly unknown[],
  drawn: Screens,
  now: Screens,
): unknown[] | null {
  const [list, shape] = ACTIONS[action];
  const out = [...args];
  if (shape === "e" || shape === "ee") {
    for (let i = 0; i < shape.length; i += 1) {
      const at = entryNow(drawn, now, list, args[i] as number);
      if (at === null) return null;
      out[i] = at;
    }
    return out;
  }
  // "ec" / "ecc": an entry, then child indices inside it.
  for (let i = 1; i < shape.length; i += 1) {
    const at = childNow(drawn, now, list as "help" | "credits", args[0] as number, args[i] as number);
    if (at === null) return null;
    out[0] = at[0];
    out[i] = at[1];
  }
  return out;
}

/** The content actions of `store`, each addressing the drawn entry in the
 * screens as they are when it is called. */
export function contentActionsNow<S extends { [K in ContentAction]: (...args: any[]) => any }>(
  store: S,
  drawn: Screens | null,
  stored: () => Screens | null | undefined,
): S {
  const drawnScreens = drawn ?? emptyScreens();
  const wrapped: Record<string, unknown> = { ...store };
  for (const action of Object.keys(ACTIONS) as ContentAction[]) {
    wrapped[action] = (...args: unknown[]) => {
      const now = stored();
      const at = now === undefined ? args : contentArgsNow(action, args, drawnScreens, now ?? emptyScreens());
      if (at === null) return action === "renameAchievement" ? false : undefined;
      return (store[action] as (...a: unknown[]) => unknown)(...at);
    };
  }
  return wrapped as S;
}
