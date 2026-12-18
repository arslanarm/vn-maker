import { parseLine, sourceOffset } from "./stageRich";
import type { StageTextMetrics } from "./stageText";

/** How long to wait for the player to show a line that was just written. */
const SHOWN_WAIT_MS = 3000;

/** A line on several pages shows only part of it: the field would not match.
 * The player lays out no spaces or line breaks at the start or the end of a
 * line, so a line being typed ("Abc ") is still whole when its last letters
 * are those (QA C1). */
export function onSeveralPages(metrics: Pick<StageTextMetrics, "lines" | "source">): boolean {
  const lines = metrics.lines;
  if (lines.length === 0) return false;
  const text = parseLine(metrics.source)?.text ?? metrics.source;
  const first = /^[ \n]*/.exec(text)![0].length;
  const last = text.length - /[ \n]*$/.exec(text)![0].length;
  if (last <= first) return false;
  return lines[0].start > first || lines[lines.length - 1].end < last;
}

/** Where the panel's text box puts the cursor when a line moves there: after
 * the letter the stage field's caret stood at, so typing goes on in place
 * (QA C1). Null when it was not being typed: the box opens at the start. */
export function panelCaret(source: string, letters: number | null | undefined): number | null {
  if (letters === null || letters === undefined) return null;
  return sourceOffset(source, Math.max(0, letters));
}

/** Asks the player for the line until it shows `source` (it may still be
 * taking the last edit in), or until `stale` says nobody waits any more: a
 * request sent after the field has closed would hide the player's letters
 * again, leaving an empty box on the stage (QA C1b). */
export async function measureShown(
  ask: (hide: boolean) => Promise<StageTextMetrics | null>,
  source: string,
  hide: boolean,
  stale: () => boolean = () => false,
): Promise<StageTextMetrics | null> {
  const until = Date.now() + SHOWN_WAIT_MS;
  for (;;) {
    const metrics = await ask(hide);
    if (stale()) return null;
    if ((metrics && metrics.source === source) || Date.now() > until) return metrics;
    await new Promise((resolve) => setTimeout(resolve, 80));
    if (stale()) return null;
  }
}
