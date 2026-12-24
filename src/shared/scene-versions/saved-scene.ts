import { isRecord } from '../records';

/*
 * Scenes and prefabs as they are in their files. Comparing and merging versions of them only needs
 * to know that a file is a list of objects with components, so files with components of a newer
 * version of Easel work too.
 */

export interface SavedComponent {
  type: string;
  [property: string]: unknown;
}

export interface SavedObject {
  id: string;
  name: string;
  parent: string | null;
  components: SavedComponent[];
  [property: string]: unknown;
}

export interface SavedScene {
  objects: SavedObject[];
  [key: string]: unknown;
}

const FORMATS = { '.scene.json': 'easel-scene', '.prefab.json': 'easel-prefab' };

/** True for files that are compared and merged by object. */
export function hasObjects(path: string): boolean {
  return Object.keys(FORMATS).some((extension) => path.endsWith(extension));
}

export function isPrefab(scene: SavedScene): boolean {
  return scene['format'] === FORMATS['.prefab.json'];
}

/** Reads a scene or prefab. Null if it is not one, or if its objects make no tree. */
export function parseSavedScene(text: string): SavedScene | null {
  let data: unknown;
  try {
    data = JSON.parse(text);
  } catch {
    return null;
  }
  if (!isRecord(data) || !Object.values(FORMATS).includes(String(data['format']))) return null;
  const { objects } = data;
  if (!Array.isArray(objects)) return null;
  const known = new Set<string>();
  for (const object of objects as unknown[]) {
    if (!isSavedObject(object) || known.has(object.id)) return null;
    // Parents come first, so there are no circles either.
    if (object.parent !== null && !known.has(object.parent)) return null;
    known.add(object.id);
  }
  const scene = data as SavedScene;
  const roots = scene.objects.filter((object) => object.parent === null);
  return isPrefab(scene) && roots.length !== 1 ? null : scene;
}

function isSavedObject(value: unknown): value is SavedObject {
  if (!isRecord(value)) return false;
  const { id, name, parent, components } = value;
  if (typeof id !== 'string' || id === '' || typeof name !== 'string') return false;
  if (parent !== null && typeof parent !== 'string') return false;
  if (!Array.isArray(components)) return false;
  const types = components.map((c: unknown) => (isRecord(c) ? c['type'] : undefined));
  return types.every((t) => typeof t === 'string') && new Set(types).size === types.length;
}

/** The ids of the children of each object, in order. Those at the top are under null. */
export function childrenOf(objects: Iterable<SavedObject>): Map<string | null, string[]> {
  const children = new Map<string | null, string[]>();
  for (const { id, parent } of objects) {
    const siblings = children.get(parent);
    if (siblings) siblings.push(id);
    else children.set(parent, [id]);
  }
  return children;
}

/** The names of an object and what it is inside, from the top. */
export function pathOf(id: string, objects: ReadonlyMap<string, SavedObject>): string[] {
  const names: string[] = [];
  for (let object = objects.get(id); object; object = objects.get(object.parent ?? '')) {
    names.unshift(object.name);
  }
  return names;
}

export function byId(scene: SavedScene): Map<string, SavedObject> {
  return new Map(scene.objects.map((object) => [object.id, object]));
}

const ATTRIBUTES = 'attributes';

/** The values of a component by name, with the attributes of a script one by one. */
export function readValues(component: SavedComponent): Map<string, unknown> {
  const values = new Map<string, unknown>();
  for (const [name, value] of Object.entries(component)) {
    if (name === 'type') continue;
    // A component of a package can have a field with that name, which is a value like any other.
    if (name === ATTRIBUTES && component.type.startsWith('script:') && isRecord(value)) {
      for (const [k, v] of Object.entries(value)) values.set(`${ATTRIBUTES}.${k}`, v);
    } else values.set(name, value);
  }
  return values;
}

/** The opposite of {@link readValues}. */
export function writeValues(type: string, values: ReadonlyMap<string, unknown>): SavedComponent {
  const component: SavedComponent = { type };
  const attributes: [string, unknown][] = [];
  for (const [name, value] of values) {
    if (name.startsWith(`${ATTRIBUTES}.`)) {
      attributes.push([name.slice(ATTRIBUTES.length + 1), value]);
    } else component[name] = value;
  }
  // The game expects that a script has them, also without any.
  if (attributes.length > 0 || type.startsWith('script:')) {
    component[ATTRIBUTES] = Object.fromEntries(attributes);
  }
  return component;
}

/** What a property means that was left out of the file, as far as that is the same everywhere. */
function meaning(property: string, value: unknown): unknown {
  if (value !== undefined) return value;
  return property === 'enabled' ? true : property === 'tags' ? [] : undefined;
}

export function sameProperty(property: string, a: unknown, b: unknown): boolean {
  return sameValue(meaning(property, a), meaning(property, b));
}

/** Compares values from JSON. The order of keys does not matter. */
export function sameValue(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  if (!isRecord(a) || !isRecord(b)) return false;
  const keys = Object.keys(a);
  return (
    keys.length === Object.keys(b).length &&
    keys.every((key) => Object.hasOwn(b, key) && sameValue(a[key], b[key]))
  );
}
