import { unitsOfMeasure } from "parse-ingredient";

/**
 * Renders a canonical unit id for display, pluralizing it to match the
 * given quantity (e.g. "cup" for 1, "cups" for 2.5). `unitsOfMeasure` ids
 * are always the singular form, so this just looks up the matching plural.
 */
export function pluralizeUnit(unitId: string | null, quantity: number | null): string | null {
  if (!unitId) return null;
  const isSingular = quantity !== null && Math.abs(quantity - 1) < 1e-9;
  if (isSingular) return unitId;
  return unitsOfMeasure[unitId]?.plural ?? `${unitId}s`;
}

/**
 * Pluralizes a free-text noun for a count -- "knife" -> "knives", "batch" ->
 * "batches", "berry" -> "berries". Covers the regular English patterns a
 * shopping list actually hits (supply names, package labels); anything it
 * doesn't recognise falls back to adding an "s". Not for canonical unit ids
 * -- those go through pluralizeUnit, which knows their real plurals.
 */
export function pluralizeWord(word: string, quantity: number): string {
  if (quantity === 1) return word;
  const lower = word.toLowerCase();
  if (/[^aeiou]y$/.test(lower)) return `${word.slice(0, -1)}ies`;
  if (/(s|x|ch|sh)$/.test(lower)) return `${word}es`;
  if (/(kni|wi|li)fe$/.test(lower)) return `${word.slice(0, -2)}ves`;
  return `${word}s`;
}

/** "1 knife" / "29 knives" -- the count followed by the correctly pluralized noun. */
export function pluralize(quantity: number, word: string): string {
  return `${quantity} ${pluralizeWord(word, quantity)}`;
}
