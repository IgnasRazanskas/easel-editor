const SUFFIX = /^(.*?)(?: \((\d+)\))?$/;

/** Turns a name from code into a label, like Unity: `moveSpeed` → `Move Speed`. */
export function labelFromName(name: string): string {
  const words = name.replace(/([a-z0-9])([A-Z])|[_-]+/g, '$1 $2').trim();
  return words.replace(/(^|\s)[a-z]/g, (start) => start.toUpperCase());
}

/** The name without the ` (n)` that {@link uniqueName} adds. */
export function stemOf(name: string): string {
  return SUFFIX.exec(name)?.[1] ?? name;
}

/**
 * Returns `base` if no sibling uses it, otherwise `base (1)`, `base (2)`, … like Unity.
 * A base that already ends in ` (n)` is treated as its stem.
 */
export function uniqueName(base: string, taken: Iterable<string>): string {
  const names = new Set(taken);
  if (!names.has(base)) return base;
  const stem = SUFFIX.exec(base)?.[1] ?? base;
  for (let n = 1; ; n += 1) {
    const candidate = `${stem} (${n})`;
    if (!names.has(candidate)) return candidate;
  }
}
