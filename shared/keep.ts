// What a newer Patchboard saved and this one doesn't know. It is kept as it
// came, so going back a version and saving loses nothing, and it is never
// used: no code reads it, and nothing but its size is checked. New meaning
// goes in a new field, never in a new value of an old one, which would be
// dropped here like any other bad value.

/** The most a board, or the app layout, may hold that this version doesn't know, in characters. */
export const KEEP_MAX = 256 * 1024;
export const KEEP_ERROR = "This holds more settings than Patchboard can keep that it doesn't know (256 KB).";

/** The fields of `raw` that aren't in `known`. */
export function unknownFields(raw: object, known: ReadonlySet<string>): Record<string, unknown> {
  return Object.fromEntries(Object.entries(raw).filter(([k, v]) => !known.has(k) && v !== undefined));
}

/** Something that can't be written down at all (it holds itself, or goes thousands deep) is over any limit. */
export function sizeOf(x: object): number {
  if (!Object.keys(x).length) return 0;
  try {
    return JSON.stringify(x).length;
  } catch {
    return Infinity;
  }
}
