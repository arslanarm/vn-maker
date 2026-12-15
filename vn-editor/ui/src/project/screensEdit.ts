import type { Achievement } from "../gen/Achievement";
import type { CreditBlock } from "../gen/CreditBlock";
import type { CreditSection } from "../gen/CreditSection";
import type { HelpRow } from "../gen/HelpRow";
import type { HelpSection } from "../gen/HelpSection";
import type { JukeboxTrack } from "../gen/JukeboxTrack";
import type { Screens } from "../gen/Screens";
import type { SplashEntry } from "../gen/SplashEntry";
import { emptyScreens, screensHaveContent } from "./screens";

export type IdCollection = "splash" | "help" | "credits" | "jukebox" | "achievements";
export type ExtraCollection = "jukebox" | "achievements" | "credits";
export type IdError = "empty" | "invalid" | "duplicate";

export function isScreensId(value: string): boolean {
  return /^[a-z0-9_]+$/.test(value);
}

export function usedIds(screens: Screens): string[] {
  return [
    ...(screens.splash ?? []).map((item) => item.id),
    ...(screens.help ?? []).map((item) => item.id),
    ...(screens.credits ?? []).map((item) => item.id),
    ...(screens.jukebox?.tracks ?? []).map((item) => item.id),
    ...(screens.achievements ?? []).map((item) => item.id),
  ];
}

export function freshScreensId(prefix: string, used: Iterable<string>): string {
  const taken = new Set(used);
  let index = 1;
  let id = `${prefix}_${index}`;
  while (taken.has(id)) id = `${prefix}_${++index}`;
  return id;
}

export function collectionIds(screens: Screens, collection: IdCollection): string[] {
  switch (collection) {
    case "splash":
      return (screens.splash ?? []).map((item) => item.id);
    case "help":
      return (screens.help ?? []).map((item) => item.id);
    case "credits":
      return (screens.credits ?? []).map((item) => item.id);
    case "jukebox":
      return (screens.jukebox?.tracks ?? []).map((item) => item.id);
    case "achievements":
      return (screens.achievements ?? []).map((item) => item.id);
  }
}

export function idError(
  screens: Screens,
  collection: IdCollection,
  index: number,
  id: string,
): IdError | null {
  if (!id.trim()) return "empty";
  if (!isScreensId(id)) return "invalid";
  if (collectionIds(screens, collection).some((current, i) => i !== index && current === id)) {
    return "duplicate";
  }
  return null;
}

export function moveItem<T>(items: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= items.length || to >= items.length) {
    return items;
  }
  const next = items.slice();
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

const base = (screens: Screens): Screens => ({ ...emptyScreens(), ...screens });

// ---- Splash ----
export function addSplashEntry(screens: Screens): Screens {
  const next = base(screens);
  const splash = next.splash ?? [];
  const item: SplashEntry = {
    id: freshScreensId("splash", usedIds(next)),
    text: "",
    click_to_continue: true,
    duration_ms: 0,
  };
  return { ...next, splash: [...splash, item] };
}
export function updateSplashEntry(
  screens: Screens,
  index: number,
  patch: Partial<SplashEntry>,
): Screens {
  const next = base(screens);
  const splash = (next.splash ?? []).map((item, i) => (i === index ? { ...item, ...patch } : item));
  return { ...next, splash };
}
export function removeSplashEntry(screens: Screens, index: number): Screens {
  const next = base(screens);
  return { ...next, splash: (next.splash ?? []).filter((_, i) => i !== index) };
}
export function moveSplashEntry(screens: Screens, from: number, to: number): Screens {
  const next = base(screens);
  return { ...next, splash: moveItem(next.splash ?? [], from, to) };
}

// ---- Help ----
export function addHelpSection(screens: Screens): Screens {
  const next = base(screens);
  const help = next.help ?? [];
  const section: HelpSection = {
    id: freshScreensId("help", usedIds(next)),
    title: "",
    rows: [{ keys: "", action: "" }],
  };
  return { ...next, help: [...help, section] };
}
export function updateHelpSection(
  screens: Screens,
  index: number,
  patch: Partial<HelpSection>,
): Screens {
  const next = base(screens);
  const help = (next.help ?? []).map((item, i) => (i === index ? { ...item, ...patch } : item));
  return { ...next, help };
}
export function removeHelpSection(screens: Screens, index: number): Screens {
  const next = base(screens);
  return { ...next, help: (next.help ?? []).filter((_, i) => i !== index) };
}
export function moveHelpSection(screens: Screens, from: number, to: number): Screens {
  const next = base(screens);
  return { ...next, help: moveItem(next.help ?? [], from, to) };
}
export function addHelpRow(screens: Screens, sectionIndex: number): Screens {
  const next = base(screens);
  const help = (next.help ?? []).map((section, i) =>
    i === sectionIndex
      ? { ...section, rows: [...(section.rows ?? []), { keys: "", action: "" } as HelpRow] }
      : section,
  );
  return { ...next, help };
}
export function updateHelpRow(
  screens: Screens,
  sectionIndex: number,
  rowIndex: number,
  patch: Partial<HelpRow>,
): Screens {
  const next = base(screens);
  const help = (next.help ?? []).map((section, i) =>
    i === sectionIndex
      ? {
          ...section,
          rows: (section.rows ?? []).map((row, r) => (r === rowIndex ? { ...row, ...patch } : row)),
        }
      : section,
  );
  return { ...next, help };
}
export function removeHelpRow(screens: Screens, sectionIndex: number, rowIndex: number): Screens {
  const next = base(screens);
  const help = (next.help ?? []).map((section, i) =>
    i === sectionIndex
      ? { ...section, rows: (section.rows ?? []).filter((_, r) => r !== rowIndex) }
      : section,
  );
  return { ...next, help };
}
export function moveHelpRow(
  screens: Screens,
  sectionIndex: number,
  from: number,
  to: number,
): Screens {
  const next = base(screens);
  const help = (next.help ?? []).map((section, i) =>
    i === sectionIndex ? { ...section, rows: moveItem(section.rows ?? [], from, to) } : section,
  );
  return { ...next, help };
}

// ---- Credits ----
export function addCreditPage(screens: Screens): Screens {
  const next = base(screens);
  const credits = next.credits ?? [];
  const page: CreditSection = {
    id: freshScreensId("credits", usedIds(next)),
    title: "",
    sections: [{ heading: "", body: "" }],
  };
  return { ...next, credits: [...credits, page] };
}
export function updateCreditPage(
  screens: Screens,
  index: number,
  patch: Partial<CreditSection>,
): Screens {
  const next = base(screens);
  const credits = (next.credits ?? []).map((item, i) =>
    i === index ? { ...item, ...patch } : item,
  );
  return { ...next, credits };
}
export function removeCreditPage(screens: Screens, index: number): Screens {
  const next = base(screens);
  return { ...next, credits: (next.credits ?? []).filter((_, i) => i !== index) };
}
export function moveCreditPage(screens: Screens, from: number, to: number): Screens {
  const next = base(screens);
  return { ...next, credits: moveItem(next.credits ?? [], from, to) };
}
export function addCreditBlock(screens: Screens, pageIndex: number): Screens {
  const next = base(screens);
  const credits = (next.credits ?? []).map((page, i) =>
    i === pageIndex
      ? { ...page, sections: [...(page.sections ?? []), { heading: "", body: "" } as CreditBlock] }
      : page,
  );
  return { ...next, credits };
}
export function updateCreditBlock(
  screens: Screens,
  pageIndex: number,
  blockIndex: number,
  patch: Partial<CreditBlock>,
): Screens {
  const next = base(screens);
  const credits = (next.credits ?? []).map((page, i) =>
    i === pageIndex
      ? {
          ...page,
          sections: (page.sections ?? []).map((block, b) =>
            b === blockIndex ? { ...block, ...patch } : block,
          ),
        }
      : page,
  );
  return { ...next, credits };
}
export function removeCreditBlock(screens: Screens, pageIndex: number, blockIndex: number): Screens {
  const next = base(screens);
  const credits = (next.credits ?? []).map((page, i) =>
    i === pageIndex
      ? { ...page, sections: (page.sections ?? []).filter((_, b) => b !== blockIndex) }
      : page,
  );
  return { ...next, credits };
}
export function moveCreditBlock(
  screens: Screens,
  pageIndex: number,
  from: number,
  to: number,
): Screens {
  const next = base(screens);
  const credits = (next.credits ?? []).map((page, i) =>
    i === pageIndex ? { ...page, sections: moveItem(page.sections ?? [], from, to) } : page,
  );
  return { ...next, credits };
}

// ---- Jukebox ----
export function addJukeboxTrack(screens: Screens): Screens {
  const next = base(screens);
  const tracks = next.jukebox?.tracks ?? [];
  const track: JukeboxTrack = {
    id: freshScreensId("track", usedIds(next)),
    title: "",
    asset: "",
    loop: true,
  };
  return { ...next, jukebox: { ...next.jukebox, tracks: [...tracks, track] } };
}
export function updateJukeboxTrack(
  screens: Screens,
  index: number,
  patch: Partial<JukeboxTrack>,
): Screens {
  const next = base(screens);
  const tracks = (next.jukebox?.tracks ?? []).map((item, i) =>
    i === index ? { ...item, ...patch } : item,
  );
  return { ...next, jukebox: { ...next.jukebox, tracks } };
}
export function removeJukeboxTrack(screens: Screens, index: number): Screens {
  const next = base(screens);
  return {
    ...next,
    jukebox: { ...next.jukebox, tracks: (next.jukebox?.tracks ?? []).filter((_, i) => i !== index) },
  };
}
export function moveJukeboxTrack(screens: Screens, from: number, to: number): Screens {
  const next = base(screens);
  return {
    ...next,
    jukebox: { ...next.jukebox, tracks: moveItem(next.jukebox?.tracks ?? [], from, to) },
  };
}

// ---- Achievements ----
export function addAchievement(screens: Screens): Screens {
  const next = base(screens);
  const achievements = next.achievements ?? [];
  const achievement: Achievement = {
    id: freshScreensId("achievement", usedIds(next)),
    title: "",
    description: "",
    hidden: false,
    icon: null,
    condition: { all: [] },
  };
  return { ...next, achievements: [...achievements, achievement] };
}
export function updateAchievement(
  screens: Screens,
  index: number,
  patch: Partial<Achievement>,
): Screens {
  const next = base(screens);
  const achievements = (next.achievements ?? []).map((item, i) =>
    i === index ? { ...item, ...patch } : item,
  );
  return { ...next, achievements };
}
/// Number of jukebox tracks unlocked by the achievement with this id.
export function achievementReferenceCount(screens: Screens, achievementId: string): number {
  return (screens.jukebox?.tracks ?? []).filter(
    (track) => track.requires_achievement === achievementId,
  ).length;
}

/// Remove an achievement and clear `requires_achievement` on every jukebox
/// track that referenced it (one atomic store update, no dangling ids).
export function removeAchievement(screens: Screens, index: number): Screens {
  const next = base(screens);
  const removed = next.achievements?.[index];
  const tracks = (next.jukebox?.tracks ?? []).map((track) =>
    removed && track.requires_achievement === removed.id
      ? { ...track, requires_achievement: null }
      : track,
  );
  return {
    ...next,
    achievements: (next.achievements ?? []).filter((_, i) => i !== index),
    jukebox: { ...next.jukebox, tracks },
  };
}
export function moveAchievement(screens: Screens, from: number, to: number): Screens {
  const next = base(screens);
  return { ...next, achievements: moveItem(next.achievements ?? [], from, to) };
}

/// Rename an achievement and update every jukebox `requires_achievement` that
/// pointed at the old id. Refuses empty, malformed or duplicate ids.
export function renameAchievement(
  screens: Screens,
  index: number,
  newId: string,
): { screens: Screens; error: IdError | null } {
  const next = base(screens);
  const error = idError(next, "achievements", index, newId);
  if (error) return { screens, error };
  const achievements = next.achievements ?? [];
  const oldId = achievements[index]?.id;
  const renamed = achievements.map((item, i) => (i === index ? { ...item, id: newId } : item));
  const tracks = (next.jukebox?.tracks ?? []).map((track) =>
    oldId && track.requires_achievement === oldId
      ? { ...track, requires_achievement: newId }
      : track,
  );
  return {
    screens: {
      ...next,
      achievements: renamed,
      jukebox: { ...next.jukebox, tracks },
    },
    error: null,
  };
}

// ---- Extras order ----
export const DEFAULT_EXTRAS_ORDER: ExtraCollection[] = ["jukebox", "achievements", "credits"];

export function effectiveExtrasOrder(screens: Screens | null | undefined): ExtraCollection[] {
  const order = (screens?.extras_order ?? []).filter(
    (item): item is ExtraCollection =>
      item === "jukebox" || item === "achievements" || item === "credits",
  );
  return [...new Set([...order, ...DEFAULT_EXTRAS_ORDER])];
}

export function moveExtrasOrder(screens: Screens, from: number, to: number): Screens {
  if (!screensHaveContent(screens)) return base(screens);
  const next = base(screens);
  return { ...next, extras_order: moveItem(effectiveExtrasOrder(next), from, to) };
}
