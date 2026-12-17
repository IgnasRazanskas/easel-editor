/**
 * Tags are short text labels on objects and assets, which scripts use to find them
 * (`entity.findByTag('enemy')`, `app.assets.findByTag('ui')`). Like in PlayCanvas, they are case
 * sensitive.
 */

/** Drops spaces around tags, and tags that are empty or there more than once. Keeps the order. */
export function normalizeTags(tags: readonly string[]): string[] {
  return [...new Set(tags.map((tag) => tag.trim()).filter((tag) => tag !== ''))];
}

/** True if both have the same tags, in any order. */
export function sameTags(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((tag) => b.includes(tag));
}

/** The tags typed in a field: a comma separates them. */
export function parseTagInput(text: string): string[] {
  return normalizeTags(text.split(','));
}

/** The tags that all of the lists have, in the order of the first. */
export function commonTags(lists: readonly (readonly string[])[]): string[] {
  const [first = [], ...rest] = lists;
  return first.filter((tag) => rest.every((list) => list.includes(tag)));
}
