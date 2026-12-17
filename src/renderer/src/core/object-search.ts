import type { GameObject } from './game-object';
import { getComponentDefinition } from './components/registry';
import { scriptNameFromType } from './components/script';
import { labelFromName } from './naming';

/** The words of a search. Nothing if it is empty. */
export function searchWords(query: string): string[] {
  const words = query.toLowerCase().split(/\s+/);
  return words.filter((word) => word !== '');
}

/** Everything about an object that a search looks at, in lower case. */
function searchableTexts(object: GameObject): string[] {
  const texts = [object.name, ...object.tags];
  for (const { type } of object.components) {
    texts.push(type, getComponentDefinition(type)?.displayName ?? type);
    const script = scriptNameFromType(type);
    if (script !== null) texts.push(script, labelFromName(script));
  }
  return texts.map((text) => text.toLowerCase());
}

/**
 * True if every word is part of the object's name, one of its tags, or the name of one of its
 * components or scripts, in any case. An empty list of words matches everything.
 */
export function matchesSearch(object: GameObject, words: readonly string[]): boolean {
  if (words.length === 0) return true;
  const texts = searchableTexts(object);
  return words.every((word) => texts.some((text) => text.includes(word)));
}

/**
 * The objects of a scene that a search finds, and the ones above them that give them their place in
 * the tree, in hierarchy order.
 * @param roots The objects at the top of the scene.
 * @returns `found` are the matches; `shown` is every object to list, those matching or above one.
 */
export function searchScene(
  roots: readonly GameObject[],
  words: readonly string[],
): { found: Set<GameObject>; shown: Set<GameObject> } {
  const found = new Set<GameObject>();
  const shown = new Set<GameObject>();
  for (const root of roots) {
    for (const object of root.walk()) {
      if (!matchesSearch(object, words)) continue;
      found.add(object);
      for (let node: GameObject | null = object; node && !shown.has(node); node = node.parent) {
        shown.add(node);
      }
    }
  }
  return { found, shown };
}
