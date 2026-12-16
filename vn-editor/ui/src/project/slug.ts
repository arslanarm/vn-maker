const CYRILLIC_TO_LATIN: Record<string, string> = {
  а: "a", б: "b", в: "v", г: "g", д: "d", е: "e", ё: "e", ж: "zh", з: "z",
  и: "i", й: "y", к: "k", л: "l", м: "m", н: "n", о: "o", п: "p", р: "r",
  с: "s", т: "t", у: "u", ф: "f", х: "kh", ц: "ts", ч: "ch", ш: "sh",
  щ: "shch", ъ: "", ы: "y", ь: "", э: "e", ю: "yu", я: "ya",
  і: "i", ї: "yi", є: "ye", ґ: "g",
};

function transliterate(value: string): string {
  return [...value.toLowerCase()]
    .map((char) => CYRILLIC_TO_LATIN[char] ?? char.normalize("NFD").replace(/[\u0300-\u036f]/g, ""))
    .join("");
}

/** A readable ASCII id base for artist-typed names (Latin, Cyrillic, accents). */
export function slugify(value: string, fallback = "item"): string {
  const slug = transliterate(value.trim())
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
  return slug || fallback;
}

/** Pick an id that is not in `taken`; append _2, _3, ... instead of overwriting. */
export function uniqueSlug(value: string, taken: Iterable<string>, fallback = "item"): string {
  const base = slugify(value, fallback);
  const used = new Set(taken);
  if (!used.has(base)) return base;
  let suffix = 2;
  while (used.has(`${base}_${suffix}`)) suffix += 1;
  return `${base}_${suffix}`;
}
