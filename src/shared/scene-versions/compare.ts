import { asRecord } from '../records';
import {
  byId,
  childrenOf,
  pathOf,
  readValues,
  sameProperty,
  sameValue,
  type SavedComponent,
  type SavedObject,
  type SavedScene,
} from './saved-scene';

/** Something of an object, or of the scene itself, that differs between two versions. */
export interface PropertyChange {
  /** The type of the component it is of, or null for the object or scene itself. */
  component: string | null;
  /**
   * Its name in the file, such as `fov`, `attributes.speed` or `settings.gravity`. It is `children`
   * for the order of the children, given as ids. Null if the whole component was added or removed.
   */
  property: string | null;
  /** Undefined if it was not in the file. */
  before: unknown;
  after: unknown;
}

export interface ObjectChange {
  kind: 'added' | 'removed' | 'changed';
  id: string;
  /** Its name and those of what it is inside, from the top. */
  path: string[];
  /** How many objects were added or removed along with it, because they are inside it. */
  inside: number;
  /** Empty for objects that were added or removed. */
  changes: PropertyChange[];
}

export interface SceneComparison {
  /** What changed in the scene itself, such as its settings. */
  scene: PropertyChange[];
  /** In the order of the newer version, followed by the removed objects. */
  objects: ObjectChange[];
}

/** Tells two versions of a scene or prefab apart, by object. Null stands for no file. */
export function compareScenes(
  before: SavedScene | null,
  after: SavedScene | null,
): SceneComparison {
  const old = before ? byId(before) : new Map<string, SavedObject>();
  const now = after ? byId(after) : new Map<string, SavedObject>();
  const place = new Map([...now.keys()].map((id, i) => [id, i]));
  const current = [...onlyIn(now, old, 'added'), ...changedObjects(old, now)];
  current.sort((a, b) => place.get(a.id)! - place.get(b.id)!);
  return {
    scene: before && after ? compareTop(before, after) : [],
    objects: [...current, ...onlyIn(old, now, 'removed')],
  };
}

/** The objects that only one version has, without those that are inside another such object. */
function onlyIn(
  objects: ReadonlyMap<string, SavedObject>,
  others: ReadonlyMap<string, SavedObject>,
  kind: 'added' | 'removed',
): ObjectChange[] {
  const tops: ObjectChange[] = [];
  const topOf = new Map<string, ObjectChange>();
  for (const { id, parent } of objects.values()) {
    if (others.has(id)) continue;
    let top = parent === null ? undefined : topOf.get(parent);
    if (top) top.inside++;
    else {
      top = { kind, id, path: pathOf(id, objects), inside: 0, changes: [] };
      tops.push(top);
    }
    topOf.set(id, top);
  }
  return tops;
}

function changedObjects(
  old: ReadonlyMap<string, SavedObject>,
  now: ReadonlyMap<string, SavedObject>,
): ObjectChange[] {
  const oldChildren = childrenOf(old.values());
  const children = childrenOf(now.values());
  return [...now.values()].flatMap((object): ObjectChange[] => {
    const { id } = object;
    const previous = old.get(id);
    if (!previous) return [];
    const changes = [
      ...compareObjects(previous, object),
      ...compareOrder(oldChildren.get(id), children.get(id)),
    ];
    if (changes.length === 0) return [];
    return [{ kind: 'changed', id, path: pathOf(id, now), inside: 0, changes }];
  });
}

/** What differs between two versions of an object, apart from its children. */
export function compareObjects(before: SavedObject, after: SavedObject): PropertyChange[] {
  const skip = new Set(['id', 'components']);
  const own = compareRecords(before, after).filter(({ property }) => !skip.has(property!));
  const old = new Map(before.components.map((c) => [c.type, c]));
  const now = new Map(after.components.map((c) => [c.type, c]));
  const components = [...new Set([...now.keys(), ...old.keys()])].flatMap((type) =>
    compareComponents(type, old.get(type), now.get(type)),
  );
  return [...own, ...components];
}

function compareComponents(
  component: string,
  before: SavedComponent | undefined,
  after: SavedComponent | undefined,
): PropertyChange[] {
  if (!before || !after) return [{ component, property: null, before, after }];
  const old = readValues(before);
  const now = readValues(after);
  return [...new Set([...now.keys(), ...old.keys()])].flatMap((property) => {
    const change = { component, property, before: old.get(property), after: now.get(property) };
    return sameProperty(property, change.before, change.after) ? [] : [change];
  });
}

function compareRecords(
  before: Readonly<Record<string, unknown>>,
  after: Readonly<Record<string, unknown>>,
  prefix = '',
): PropertyChange[] {
  return [...new Set([...Object.keys(after), ...Object.keys(before)])].flatMap((key) =>
    sameProperty(key, before[key], after[key])
      ? []
      : [{ component: null, property: prefix + key, before: before[key], after: after[key] }],
  );
}

/** What of the file is not about one object. The types of attributes follow from the scripts. */
function compareTop(before: SavedScene, after: SavedScene): PropertyChange[] {
  const skip = new Set(['objects', 'scripts', 'settings']);
  return [
    ...compareRecords(before, after).filter(({ property }) => !skip.has(property!)),
    ...compareRecords(asRecord(before['settings']), asRecord(after['settings']), 'settings.'),
    ...compareOrder(childrenOf(before.objects).get(null), childrenOf(after.objects).get(null)),
  ];
}

/** Whether children that are in both versions changed places. */
function compareOrder(before: string[] = [], after: string[] = []): PropertyChange[] {
  const old = before.filter((id) => after.includes(id));
  const now = after.filter((id) => before.includes(id));
  if (sameValue(old, now)) return [];
  return [{ component: null, property: 'children', before, after }];
}
