import { asRecord, isRecord } from './records';

/** An object as it is in a prefab file. It can have other fields too, which are merged as well. */
export interface SavedObject {
  id: string;
  name: string;
  /** Parents come before their children. Only the root has none. */
  parent: string | null;
  components: { type: string }[];
}

const TRANSFORM = 'transform';
const MESH_RENDERER = 'mesh-renderer';
/** How much numbers can differ, relative to their size, and still be the same. */
const TOLERANCE = 1e-5;

/**
 * Brings the objects of a prefab up to date with a new version of what they were made from. What was
 * changed in the prefab itself stays as it is.
 * @param base What the prefab was made from.
 * @param mine The prefab as it is now.
 * @param theirs The new version of `base`. The same objects have the same ids.
 */
export function mergeObjects<T extends SavedObject>(
  base: readonly T[],
  mine: readonly T[],
  theirs: readonly T[],
): T[] {
  const [root] = mine;
  if (!root) return [...theirs];
  const before = byId(base);
  const own = byId(mine);
  const after = byId(theirs);
  const merged = new Map<string, T>();
  for (const object of mine) {
    const next = after.get(object.id);
    if (next) merged.set(object.id, mergeObject(before.get(object.id), object, next));
    else if (!before.has(object.id)) merged.set(object.id, object); // added to the prefab
  }
  for (const object of theirs) {
    // One that is only missing in the prefab was deleted there.
    if (!own.has(object.id) && !before.has(object.id)) merged.set(object.id, object);
  }

  // What is gone stays if something was added to it, or if it still has something in it.
  const parents = new Set([...merged.values()].map((object) => object.parent));
  for (const object of [...mine].reverse()) {
    const old = before.get(object.id);
    if (!old || after.has(object.id)) continue;
    const added = object.components.filter((component) => !isUnchanged(old, component));
    if (added.length === 0 && !parents.has(object.id)) continue;
    const transform = object.components.filter(({ type }) => type === TRANSFORM);
    merged.set(object.id, { ...object, components: [...transform, ...added] });
    parents.add(object.parent);
  }

  // Those of the prefab first, in their order, so that its file changes as little as possible.
  const order = [...mine, ...theirs.filter(({ id }) => !own.has(id))].flatMap(
    ({ id }) => merged.get(id) ?? [],
  );
  const sorted = sortByParent(root.id, order);
  const reached = byId(sorted);
  const isLost = mine.some(({ id }) => merged.has(id) && !reached.has(id));
  const isMoved = ({ id, parent }: T): boolean => (own.get(id)?.parent ?? parent) !== parent;
  if (!isLost || !theirs.some(isMoved)) return sorted;
  // A new parent is gone from the prefab or is inside of the object, so all stay where they were.
  const inPlace = theirs.map((object) => ({
    ...object,
    parent: own.get(object.id)?.parent ?? object.parent,
  }));
  return mergeObjects(base, mine, inPlace);
}

/**
 * Gives the objects of a model the ids they had when it was read before. They are recognized by their
 * place and name, by only their name, by their mesh, or by what is in them.
 * @param base The objects of before, with their ids.
 * @param fresh The objects now, with any ids.
 * @param createId Makes the id of a new object. It is asked again with a higher `attempt` if the id is
 *   taken.
 */
export function keepIds<T extends SavedObject>(
  base: readonly T[],
  fresh: readonly T[],
  createId: (path: string, attempt: number) => string,
): T[] {
  const ids = new Map<string, string>();
  const old = byId(base);
  const free = new Map(old);
  const waiting = byId(fresh);
  const match = (object: T, known: T): void => {
    ids.set(object.id, known.id);
    free.delete(known.id);
    waiting.delete(object.id);
  };
  const [root] = fresh;
  const [oldRoot] = base;
  if (root && oldRoot) match(root, oldRoot);

  const paths = pathsOf(fresh);
  const oldPaths = pathsOf(base);
  const matchBy = (keyOf: (object: T, paths: ReadonlyMap<string, string>) => unknown): void => {
    const known = uniqueBy([...free.values()], (object) => keyOf(object, oldPaths));
    for (const [key, object] of uniqueBy([...waiting.values()], (o) => keyOf(o, paths))) {
      const same = known.get(key);
      if (same) match(object, same);
    }
  };
  matchBy(({ id }, paths) => paths.get(id));
  matchBy(({ name }) => name);
  matchBy(meshOf);

  const children = new Map<string, T[]>();
  for (const object of fresh) {
    if (object.parent === null) continue;
    children.set(object.parent, [...(children.get(object.parent) ?? []), object]);
  }
  for (const object of [...waiting.values()].reverse()) {
    const parents = new Set(
      (children.get(object.id) ?? []).flatMap(({ id }) => old.get(ids.get(id) ?? '')?.parent ?? []),
    );
    const [parent] = parents;
    const known = parents.size === 1 && parent !== undefined ? free.get(parent) : undefined;
    if (known) match(object, known);
  }

  const taken = new Set(old.keys());
  for (const { id } of waiting.values()) {
    let next: string;
    let attempt = 0;
    do next = createId(paths.get(id) ?? '', attempt++);
    while (taken.has(next));
    taken.add(next);
    ids.set(id, next);
  }
  const follow = (id: string): string => ids.get(id) ?? id;
  return fresh.map((object) => ({
    ...object,
    id: follow(object.id),
    parent: object.parent === null ? null : follow(object.parent),
    components: object.components.map((component) => {
      const { rootBone } = asRecord(component);
      return typeof rootBone === 'string'
        ? { ...component, rootBone: follow(rootBone) }
        : component;
    }),
  }));
}

function byId<T extends SavedObject>(objects: readonly T[]): Map<string, T> {
  return new Map(objects.map((object) => [object.id, object]));
}

/** The names that lead from the root to each object, without that of the root, by id. */
function pathsOf(objects: readonly SavedObject[]): Map<string, string> {
  const paths = new Map<string, string>();
  for (const { id, name, parent } of objects) {
    const above = parent === null ? null : paths.get(parent);
    paths.set(id, parent === null ? '' : above ? `${above}/${name}` : name);
  }
  return paths;
}

/** The objects by their key, without those that have none or share it. */
function uniqueBy<T>(objects: readonly T[], keyOf: (object: T) => unknown): Map<unknown, T> {
  const found = new Map<unknown, T>();
  const shared = new Set<unknown>();
  for (const object of objects) {
    const key = keyOf(object);
    if (key === undefined || found.has(key)) shared.add(key);
    else found.set(key, object);
  }
  for (const key of shared) found.delete(key);
  return found;
}

function meshOf({ components }: SavedObject): unknown {
  return asRecord(components.find(({ type }) => type === MESH_RENDERER))['mesh'];
}

/** The root and everything in it, parents first. Leaves out what is not in it. */
function sortByParent<T extends SavedObject>(root: string, objects: readonly T[]): T[] {
  const children = new Map<string, T[]>();
  for (const object of objects) {
    if (object.parent === null) continue;
    const siblings = children.get(object.parent);
    if (siblings) siblings.push(object);
    else children.set(object.parent, [object]);
  }
  const sorted: T[] = [];
  const open = objects.filter(({ id }) => id === root);
  for (let object = open.pop(); object; object = open.pop()) {
    sorted.push(object);
    open.push(...(children.get(object.id) ?? []).reverse());
  }
  return sorted;
}

// --- Values --------------------------------------------------------------------------------------

/** @param known The object in the version of before. Without it, `mine` only gets what it lacks. */
function mergeObject<T extends SavedObject>(known: T | undefined, mine: T, theirs: T): T {
  const base = known ?? { ...theirs, components: [] };
  const typesOf = ({ components }: T) => new Map(components.map((c) => [c.type, c]));
  const [old, own, next] = [typesOf(base), typesOf(mine), typesOf(theirs)];
  const components = mine.components.flatMap((component) => {
    const before = old.get(component.type);
    const after = next.get(component.type);
    if (before && after) return [mergeFields(before, component, after)];
    if (before && isUnchanged(base, component)) return [];
    return [component];
  });
  // One that `base` has too was removed from the prefab.
  const added = theirs.components.filter(({ type }) => !own.has(type) && !old.has(type));
  return { ...mergeFields(base, mine, theirs), components: [...components, ...added] };
}

/** Takes over the fields that are new in `theirs`, apart from those that were changed in `mine`. */
function mergeFields<T extends object>(base: T, mine: T, theirs: T): T {
  const [before, own, after] = [asRecord(base), asRecord(mine), asRecord(theirs)];
  const result = { ...own };
  for (const field of new Set([...Object.keys(before), ...Object.keys(after)])) {
    if (isSame(before[field], after[field])) continue;
    if (isSame(own[field], before[field])) {
      if (after[field] === undefined) delete result[field];
      else result[field] = after[field];
    } else if (field === 'materials') {
      result[field] = mergeSlots(listOf(before[field]), listOf(own[field]), listOf(after[field]));
    }
  }
  return result as T;
}

/** Keeps the materials that were chosen for slots, also if the slots are in another order now. */
function mergeSlots(
  base: readonly unknown[],
  mine: readonly unknown[],
  theirs: readonly unknown[],
): unknown[] {
  const free = new Set(base.keys());
  const places = theirs.map((material, slot) => {
    const isIt = (i: number): boolean => free.has(i) && isSame(base[i], material);
    const place = isIt(slot) ? slot : base.findIndex((_, i) => isIt(i));
    free.delete(place);
    return place;
  });
  return theirs.map((material, slot) => {
    const known = places[slot]!;
    // The model has another material there, but it is the same slot.
    const place = known < 0 && free.has(slot) ? slot : known;
    return place < 0 || isSame(mine[place], base[place]) ? material : (mine[place] ?? null);
  });
}

/** True for a component that is still as `base` has it. A mesh that is gone has nothing to change. */
function isUnchanged(base: SavedObject, component: { type: string }): boolean {
  const { type } = component;
  const before = asRecord(base.components.find((c) => c.type === type));
  if (before['type'] === undefined) return false;
  const now = asRecord(component);
  if (type === TRANSFORM) return true; // every object has one
  if (type === MESH_RENDERER) return before['mesh'] === now['mesh'];
  return [...new Set([...Object.keys(before), ...Object.keys(now)])].every((field) => {
    const isDefault = field === 'enabled' && before[field] === undefined && now[field] === true;
    return isDefault || isSame(before[field], now[field]);
  });
}

function listOf(value: unknown): readonly unknown[] {
  return Array.isArray(value) ? value : [];
}

/** Compares values of files, in which what is empty can be left out. */
function isSame(a: unknown, b: unknown): boolean {
  if (typeof a === 'number' && typeof b === 'number') {
    return Math.abs(a - b) <= TOLERANCE * Math.max(1, Math.abs(a), Math.abs(b));
  }
  if (isRecord(a) && isRecord(b)) {
    return [...new Set([...Object.keys(a), ...Object.keys(b)])].every((k) => isSame(a[k], b[k]));
  }
  if ((Array.isArray(a) || isEmpty(a)) && (Array.isArray(b) || isEmpty(b))) {
    const [x, y] = [listOf(a), listOf(b)];
    return Array.from({ length: Math.max(x.length, y.length) }).every((_, i) => isSame(x[i], y[i]));
  }
  return Object.is(a, b) || (isEmpty(a) && isEmpty(b));
}

function isEmpty(value: unknown): boolean {
  return value === undefined || value === null;
}
