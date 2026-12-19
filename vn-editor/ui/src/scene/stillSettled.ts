/**
 * The stage still's request key: everything the still sent to the player is
 * built from. Equal keys mean the same still, so the preview frame can say it
 * has settled on what the editor shows (`data-still-settled`, #3wk99z9q).
 */
export function stillRequestKey(parts: ReadonlyArray<string | number>): string {
  return parts.map(String).join("\u0001");
}

/** The player has been sent the still for exactly the wanted request. */
export function stillSettled(wanted: string, sent: string): boolean {
  return sent !== "" && sent === wanted;
}
