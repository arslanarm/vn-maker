import type { RecentProject } from "../api/types";

const RECENTS_IN_MENU = 5;
const plain = (path: string) => path.replace(/[\\/]+$/, "");

/** The project's folder without the way to it. */
export function folderName(path: string): string {
  return plain(path).split(/[\\/]/).pop() ?? path;
}

/** The last projects without the open one. `sameName`: another project in the
 * list, or the open one, is called the same, so the name alone can't tell. */
export function recentsToOffer(recent: RecentProject[], openTitle: string, open: (string | null | undefined)[]): (RecentProject & { sameName: boolean })[] {
  const here = new Set(open.filter((path): path is string => Boolean(path)).map(plain));
  const shown = recent.filter((entry) => !here.has(plain(entry.path))).slice(0, RECENTS_IN_MENU);
  const names = [openTitle, ...shown.map((entry) => entry.title)];
  return shown.map((entry) => ({ ...entry, sameName: names.filter((name) => name === entry.title).length > 1 }));
}
