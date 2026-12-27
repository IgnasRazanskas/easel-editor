import { parseSceneIcon, sameSceneIcon } from '../../../../shared/object-looks';
import { sameTags } from '../../../../shared/tags';
import { remapComponentIds, type Component, type ComponentData } from '../component';
import { isPlaceholder, PackageComponent } from '../components/package';
import { withDefaults } from '../components/registry';
import { ScriptComponent, scriptNameFromType } from '../components/script';
import { TransformComponent } from '../components/transform';
import type { GameObject } from '../game-object';
import { serializeGameObject, type GameObjectData } from '../serialization';
import { valuesEqual } from '../values';
import type { Prefab, PrefabLinkData, PrefabLookup } from './prefab';

/** A difference between an object of a prefab instance and that object in the prefab. */
export type ObjectOverride =
  | { kind: 'name' | 'enabled' | 'tags' | 'static' | 'sceneIcon'; object: GameObject }
  | { kind: 'property'; object: GameObject; component: string; property: string }
  | { kind: 'component-added' | 'component-removed'; object: GameObject; component: string };

/**
 * One difference between a prefab instance and its prefab.
 *
 * Overrides are not stored while editing. They are found by comparing the two, so every way to
 * edit an object, undo included, gets them right without knowing about prefabs.
 */
export type Override =
  | ObjectOverride
  | { kind: 'object-added'; object: GameObject }
  /** `object` is the id of the missing object in the prefab. */
  | { kind: 'object-removed'; object: string; name: string };

// --- Instances ---------------------------------------------------------------------------------

/** True for the topmost object of a prefab instance. */
export function isInstanceRoot(object: GameObject): boolean {
  const link = object.prefabLink;
  return link !== null && link.object === link.prefab;
}

/** The topmost object of the prefab instance that `object` is part of, or null if it is not. */
export function instanceRoot(object: GameObject): GameObject | null {
  const prefab = object.prefabLink?.prefab;
  if (prefab === undefined) return null;
  for (let o: GameObject | null = object; o?.prefabLink?.prefab === prefab; o = o.parent) {
    if (isInstanceRoot(o)) return o;
  }
  return null;
}

/**
 * The objects of a prefab instance by their id in the prefab, parents first. Objects that were
 * added to the instance are not part of it.
 * @param top The instance's root, or another object of it to get only that one and those below.
 */
export function instanceObjects(top: GameObject): Map<string, GameObject> {
  const objects = new Map<string, GameObject>();
  const prefab = top.prefabLink?.prefab;
  const visit = (object: GameObject): void => {
    const link = object.prefabLink;
    if (!link || link.prefab !== prefab || objects.has(link.object)) return;
    objects.set(link.object, object);
    // An instance of the same prefab further down is an addition, not a part of this one.
    for (const child of object.children) if (!isInstanceRoot(child)) visit(child);
  };
  visit(top);
  return objects;
}

// --- Component values --------------------------------------------------------------------------

const ATTRIBUTE_PREFIX = 'attributes.';

/** The name a script attribute has as a property, in overrides. */
export function attributeProperty(name: string): string {
  return ATTRIBUTE_PREFIX + name;
}

/**
 * The values of a component, with script attributes one by one so each can be overridden. A
 * component that does not say whether it is enabled is, so that does not count as a difference.
 */
export function readProperties(data: ComponentData): Map<string, unknown> {
  const properties = new Map<string, unknown>();
  const isScript = scriptNameFromType(data.type) !== null;
  for (const [name, value] of Object.entries(data)) {
    if (name === 'type') continue;
    if (isScript && name === 'attributes' && typeof value === 'object' && value !== null) {
      for (const [k, v] of Object.entries(value)) properties.set(attributeProperty(k), v);
    } else {
      properties.set(name, value);
    }
  }
  if (data.type !== TransformComponent.type && !properties.has('enabled')) {
    properties.set('enabled', true);
  }
  return properties;
}

/**
 * The values of a component of an instance, and those that it has in the prefab. They are as in the
 * files if one of them is only a placeholder, because nobody knows the defaults then.
 */
export function readBoth(
  component: Component,
  theirs: ComponentData,
): [own: Map<string, unknown>, expected: Map<string, unknown>] {
  if (component instanceof PackageComponent && (component.problem || isPlaceholder(theirs))) {
    const own = { ...component.saved, type: component.type };
    return [readProperties(own), readProperties(theirs)];
  }
  return [readProperties(component.allProperties()), readProperties(withDefaults(theirs))];
}

/**
 * The opposite of {@link readProperties}. Script attributes and fields of packages that are left
 * out are removed.
 */
export function writeProperties(
  component: Component,
  properties: ReadonlyMap<string, unknown>,
): void {
  if (component instanceof PackageComponent) {
    component.replaceValues(Object.fromEntries(properties));
    return;
  }
  const values: Record<string, unknown> = {};
  const attributes: Record<string, unknown> = {};
  for (const [name, value] of properties) {
    if (name.startsWith(ATTRIBUTE_PREFIX)) attributes[name.slice(ATTRIBUTE_PREFIX.length)] = value;
    else values[name] = value;
  }
  if (component instanceof ScriptComponent) values['attributes'] = attributes;
  component.applyValues(values);
}

/**
 * Where an instance is and which way it faces is its own business, like its name: it neither
 * follows the prefab nor counts as an override.
 */
export function isPlacement(component: string, property: string): boolean {
  return component === TransformComponent.type && ['position', 'rotation'].includes(property);
}

// --- Comparing ---------------------------------------------------------------------------------

/** Turns ids of the prefab's objects into ids of the instance's objects. */
export function toInstanceIds(objects: ReadonlyMap<string, GameObject>): (text: string) => string {
  return (text) => objects.get(text)?.id ?? text;
}

/** Everything an instance changed about its prefab. */
export function findOverrides(root: GameObject, prefab: Prefab): Override[] {
  const objects = instanceObjects(root);
  const toInstance = toInstanceIds(objects);
  const members = new Set(objects.values());
  const overrides: Override[] = [];
  for (const [id, object] of objects) {
    const data = prefab.find(id);
    if (!data) continue;
    overrides.push(...compareObject(object, data, toInstance));
    for (const child of object.children) {
      if (!members.has(child)) overrides.push({ kind: 'object-added', object: child });
    }
  }
  for (const { id, name } of removedObjects(objects, prefab)) {
    overrides.push({ kind: 'object-removed', object: id, name });
  }
  return overrides;
}

/** The objects of a prefab that an instance lacks. Only the top of each; the rest goes along. */
function removedObjects(
  objects: ReadonlyMap<string, GameObject>,
  prefab: Prefab,
): readonly GameObjectData[] {
  return prefab.objects.filter(
    ({ id, parent }) => !objects.has(id) && parent !== null && objects.has(parent),
  );
}

/**
 * The objects of an instance that something was changed on: those with overrides of their own, those
 * added to the instance, and those that an object of the prefab was removed from.
 */
export function overriddenObjects(root: GameObject, prefab: Prefab): Set<GameObject> {
  const objects = instanceObjects(root);
  const changed = findOverrides(root, prefab).map((override) => {
    if (override.kind !== 'object-removed') return override.object;
    const parent = prefab.find(override.object)?.parent;
    return parent ? objects.get(parent) : undefined;
  });
  return new Set(changed.filter((object) => object !== undefined));
}

/** The overrides of a single object, without its children. */
export function compareObject(
  object: GameObject,
  data: GameObjectData,
  toInstance: (text: string) => string,
): ObjectOverride[] {
  const overrides: ObjectOverride[] = [];
  const isRoot = isInstanceRoot(object);
  if (!isRoot && object.name !== data.name) overrides.push({ kind: 'name', object });
  // Like its place, whether an instance is on is up to whoever uses it.
  if (!isRoot && object.enabled !== (data.enabled ?? true)) {
    overrides.push({ kind: 'enabled', object });
  }
  if (!sameTags(object.tags, data.tags ?? [])) overrides.push({ kind: 'tags', object });
  if (object.static !== (data.static ?? null)) overrides.push({ kind: 'static', object });
  if (!sameSceneIcon(object.sceneIcon, parseSceneIcon(data.sceneIcon))) {
    overrides.push({ kind: 'sceneIcon', object });
  }

  const inPrefab = new Map(data.components.map((c) => [c.type, c]));
  for (const component of object.components) {
    const { type } = component;
    const theirs = inPrefab.get(type);
    inPrefab.delete(type);
    if (!theirs) {
      overrides.push({ kind: 'component-added', object, component: type });
      continue;
    }
    if (component instanceof PackageComponent && component.savedOverrides) {
      for (const property of component.savedOverrides) {
        overrides.push({ kind: 'property', object, component: type, property });
      }
      continue;
    }
    const [own, expected] = readBoth(component, remapComponentIds(theirs, toInstance));
    for (const property of new Set([...own.keys(), ...expected.keys()])) {
      if (isRoot && isPlacement(type, property)) continue;
      if (valuesEqual(own.get(property), expected.get(property))) continue;
      overrides.push({ kind: 'property', object, component: type, property });
    }
  }
  for (const type of inPrefab.keys()) {
    overrides.push({ kind: 'component-removed', object, component: type });
  }
  return overrides;
}

/** How an override of an object is written in files, see {@link PrefabLinkData.overrides}. */
export function overrideKey(override: ObjectOverride): string {
  switch (override.kind) {
    case 'name':
    case 'enabled':
    case 'tags':
    case 'static':
    case 'sceneIcon':
      return override.kind;
    case 'property':
      return propertyKey(override.component, override.property);
    default:
      return override.component;
  }
}

export function propertyKey(component: string, property: string): string {
  return `${component}.${property}`;
}

// --- Overrides in files ------------------------------------------------------------------------

/** Links of objects as they were saved, with the overrides known at that time. */
export type SavedLinks = ReadonlyMap<GameObject, PrefabLinkData>;

/** What an object of an instance was like when its prefab was last known. */
interface LastKnown {
  link: PrefabLinkData;
  data: GameObjectData;
  /** For the root: the ids of the instance's objects in the prefab. */
  members?: readonly string[];
}

/** For the objects of instances whose prefab is missing, as nothing can be compared with it. */
const lastKnown = new WeakMap<GameObject, LastKnown>();

/** Remembers what an instance overrides while its prefab is missing. */
export function rememberInstance(root: GameObject, links: SavedLinks): void {
  const objects = instanceObjects(root);
  for (const object of objects.values()) {
    const link = links.get(object);
    if (!link) continue;
    const members = object === root ? { members: [...objects.keys()] } : {};
    lastKnown.set(object, { link, data: serializeGameObject(object), ...members });
  }
}

/** The links of an instance whose prefab is missing: as they were, and with what changed since. */
export function recallLinks(root: GameObject): Map<GameObject, PrefabLinkData> {
  const links = new Map<GameObject, PrefabLinkData>();
  const objects = instanceObjects(root);
  for (const [id, object] of objects) {
    const known = lastKnown.get(object);
    if (known?.link.id !== root.prefabLink?.prefab || known?.link.object !== id) continue;
    const { link, data, members = [] } = known;
    const { overrides } = link;
    const changes = compareObject(object, data, (text) => text).map(overrideKey);
    const gone = members.filter((member) => !objects.has(member));
    const removed = [...new Set([...(link.removed ?? []), ...gone])];
    links.set(object, {
      id: link.id,
      object: id,
      ...(overrides ? { overrides: [...new Set([...overrides, ...changes])] } : {}),
      ...(removed.length > 0 ? { removed } : {}),
    });
  }
  return links;
}

/** The links to save for `objects`. */
export function describeLinks(
  objects: Iterable<GameObject>,
  prefabs: PrefabLookup,
): Map<GameObject, PrefabLinkData> {
  const links = new Map<GameObject, PrefabLinkData>();
  for (const object of objects) {
    const link = object.prefabLink;
    if (link) links.set(object, { id: link.prefab, object: link.object });
  }
  for (const [root, rootLink] of links) {
    if (!isInstanceRoot(root)) continue;
    const prefab = prefabs(rootLink.id);
    if (!prefab) {
      for (const [object, link] of recallLinks(root))
        if (links.has(object)) links.set(object, link);
      continue;
    }
    const objects = instanceObjects(root);
    const toInstance = toInstanceIds(objects);
    for (const object of objects.values()) {
      if (links.has(object)) links.set(object, describeLink(object, prefab, objects, toInstance));
    }
  }
  return links;
}

/**
 * The link to save for one object of an instance.
 * @param objects All objects of the instance, see {@link instanceObjects}.
 * @param toInstance See {@link toInstanceIds}.
 */
export function describeLink(
  object: GameObject,
  prefab: Prefab,
  objects: ReadonlyMap<string, GameObject>,
  toInstance: (text: string) => string,
): PrefabLinkData {
  const id = object.prefabLink!.object;
  const data = prefab.find(id);
  const overrides = data ? compareObject(object, data, toInstance).map(overrideKey) : [];
  const removed = isInstanceRoot(object) ? removedObjects(objects, prefab) : [];
  return {
    id: prefab.id,
    object: id,
    overrides,
    ...(removed.length > 0 ? { removed: removed.map((missing) => missing.id) } : {}),
  };
}

/** What to leave alone when an instance is brought up to date with its prefab. */
export class KeptOverrides {
  /** Overrides by the id of the object in the prefab. */
  private readonly keys = new Map<string, Set<string>>();
  private readonly removed = new Set<string>();
  /** Objects that were saved without knowing what they override, so all of it is kept. */
  private readonly unknown = new Set<string>();

  static from(overrides: readonly Override[]): KeptOverrides {
    const kept = new KeptOverrides();
    for (const override of overrides) {
      if (override.kind === 'object-removed') kept.removed.add(override.object);
      else if (override.kind !== 'object-added') {
        const id = override.object.prefabLink?.object;
        if (id !== undefined) kept.add(id, overrideKey(override));
      }
    }
    return kept;
  }

  static fromSaved(root: GameObject, links: SavedLinks): KeptOverrides {
    const kept = new KeptOverrides();
    for (const [id, object] of instanceObjects(root)) {
      const { overrides, removed } = links.get(object) ?? {};
      if (overrides) for (const key of overrides) kept.add(id, key);
      else kept.unknown.add(id);
      for (const removedId of removed ?? []) kept.removed.add(removedId);
    }
    return kept;
  }

  /** @param key See {@link overrideKey}. */
  has(object: string, key: string): boolean {
    return this.unknown.has(object) || (this.keys.get(object)?.has(key) ?? false);
  }

  /** True if a component of an object is known to have been added to the instance. */
  isAdded(object: string, component: string): boolean {
    return this.keys.get(object)?.has(component) ?? false;
  }

  /** True if an object of the prefab is missing on purpose, rather than new in the prefab. */
  isRemoved(prefab: Prefab, object: string): boolean {
    return this.removed.has(object) || this.unknown.has(prefab.id);
  }

  private add(object: string, key: string): void {
    const keys = this.keys.get(object);
    if (keys) keys.add(key);
    else this.keys.set(object, new Set([key]));
  }
}
