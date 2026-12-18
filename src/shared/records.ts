/*
 * Helpers for files that keep something for each asset, by the path of the asset below `public`.
 */

/** Gives what is kept for assets that were moved their new paths, from old path to new path. */
export function moveKeys<T>(
  record: Readonly<Record<string, T>>,
  moves: ReadonlyMap<string, string>,
): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).map(([path, value]) => [moves.get(path) ?? path, value]),
  );
}

/** Leaves out what is kept for assets that are gone. */
export function pruneKeys<T>(
  record: Readonly<Record<string, T>>,
  exists: (path: string) => boolean,
): Record<string, T> {
  return Object.fromEntries(Object.entries(record).filter(([path]) => exists(path)));
}

/** Sorts the paths, so that a change of the file stays small. */
export function sortKeys<T>(record: Readonly<Record<string, T>>): Record<string, T> {
  return Object.fromEntries(
    Object.entries(record).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** The object, or an empty one for what is not an object. */
export function asRecord(value: unknown): Record<string, unknown> {
  return isRecord(value) ? value : {};
}
