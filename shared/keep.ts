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

export const sizeOf = (x: object): number => (Object.keys(x).length ? JSON.stringify(x).length : 0);
