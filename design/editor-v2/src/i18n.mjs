// Mockup strings. English is the key; a missing Russian string fails the render of a ru frame.
import { ru } from "./ru.mjs";
let lang = "en";
export const missing = new Set();
export const setLang = (l) => { lang = l; };
export const isRu = () => lang === "ru";
export const T = (s) => {
  if (lang === "en") return s;
  if (!(s in ru)) missing.add(s);
  return ru[s] ?? s;
};
