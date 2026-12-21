/**
 * Elements that are one item of a drawn list whose group reports the items
 * as `item_rects` (title buttons, quick-menu buttons, jukebox tracks). A
 * selected list item gets the item style (a solid 1 px frame with a light
 * fill of the same colour, #fqrtuzj5), not the frame of a whole element.
 */
export function isListItemElement(id: string): boolean {
  return /^(title\.button\.|game\.quick\.button\.|extras\.jukebox\.track\.)/.test(id);
}
