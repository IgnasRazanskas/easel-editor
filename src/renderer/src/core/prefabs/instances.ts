import { parseSceneIcon } from '../../../../shared/object-looks';
import { remapComponentIds, type Component, type ComponentData } from '../component';
import { namesOfField, PackageComponent } from '../components/package';
import { getComponentDefinition } from '../components/registry';
import { createId, type GameObject } from '../game-object';
import type { ScriptSchema } from '../project-library';
import { Scene } from '../scene';
import {
  deserializeScene,
  instantiate,
  sceneToJSON,
  serializeGameObject,
  type GameObjectData,
  type SceneData,
} from '../serialization';
import {
  describeLinks,
  findOverrides,
  instanceObjects,
  isInstanceRoot,
  isPlacement,
  KeptOverrides,
  propertyKey,
  readBoth,
  rememberInstance,
  writeProperties,
  type SavedLinks,
} from './overrides';
import type { Prefab, PrefabLinkData, PrefabLookup } from './prefab';

// --- Creating and unpacking --------------------------------------------------------------------

/** Builds a new instance of a prefab. It is not in a scene yet. */
export function createInstance(prefab: Prefab): GameObject {
  const objects = prefab.objects.map((o) => ({ ...o, prefab: { id: prefab.id, object: o.id } }));
  const [root] = instantiate(objects, { newIds: true });
  if (!root) throw new Error(`Prefab ${prefab.path} is empty`);
  root.setName(prefab.name);
  return root;
}

/**
 * Takes an instance apart by one level: what came from prefabs inside its prefab stays connected
 * to those, so an instance of a variant becomes one of the prefab the variant is based on.
 * @param top The instance's root, or another object of it to free only that one and those below.
 */
export function unpackOnce(top: GameObject, prefabs: PrefabLookup): void {
  const prefab = top.prefabLink && prefabs(top.prefabLink.prefab);
  for (const [id, object] of instanceObjects(top)) {
    const inner = prefab?.find(id)?.prefab;
    connect(object, inner ? { prefab: inner.id, object: inner.object } : null);
  }
}

/** Connects an object to another object of a prefab, or to none. */
export function connect(object: GameObject, link: GameObject['prefabLink']): void {
  object.setPrefabLink(link);
  for (const component of object.components) {
    // They were about the prefab of before. From now on, all that is different counts.
    if (component instanceof PackageComponent) component.setSavedOverrides(null);
  }
}

/**
 * Frees an object that is no longer where its prefab has it, because it was copied or moved out
 * of its instance. It stays an instance if it is one by itself.
 */
export function detach(object: GameObject, prefabs: PrefabLookup): void {
  while (object.prefabLink && !isInstanceRoot(object)) unpackOnce(object, prefabs);
}

/** Copies of saved objects with fresh ids. They are not in a scene yet. */
export function copyObjects(data: readonly GameObjectData[], prefabs: PrefabLookup): GameObject[] {
  const links = new Map<GameObject, PrefabLinkData>();
  const roots = instantiate(data, { newIds: true, links });
  const scene = new Scene();
  for (const root of roots) scene.add(root);
  refreshInstances(scene, links, prefabs); // the prefabs may have changed since they were saved
  for (const root of roots) {
    scene.remove(root);
    detach(root, prefabs);
  }
  return roots;
}

// --- Bringing instances up to date -------------------------------------------------------------

/** Makes an instance match its prefab, except for what it keeps and what was added to it. */
export function syncInstance(
  scene: Scene,
  root: GameObject,
  prefab: Prefab,
  kept: KeptOverrides,
): void {
  const objects = instanceObjects(root);
  const ids = new Map([...objects].map(([id, object]) => [id, object.id]));
  // Decide which objects to add before building any, because their attributes can refer to
  // objects further down. Parents come first, so a removed parent takes its children along.
  for (const { id, parent } of prefab.objects) {
    if (ids.has(id) || parent === null || !ids.has(parent)) continue;
    if (!kept.isRemoved(prefab, id)) ids.set(id, newObjectId(scene, root, id));
  }

  const remap = (text: string): string => ids.get(text) ?? text;
  for (const data of prefab.objects) {
    const id = ids.get(data.id);
    if (id === undefined) continue;
    const parent = data.parent === null ? undefined : objects.get(data.parent);
    const object = objects.get(data.id);
    if (object) {
      if (parent && object.parent !== parent) {
        scene.move(object, parent, positionIn(scene, parent, data, prefab, objects));
      }
      syncObject(object, data, kept, remap);
    } else if (parent) {
      const added = buildObject(data, id, prefab, remap);
      scene.add(added, parent, positionIn(scene, parent, data, prefab, objects));
      objects.set(data.id, added);
    }
  }

  for (const [id, object] of objects) {
    if (!prefab.find(id) && object.scene === scene) dropObject(scene, object, kept);
  }
}

/**
 * Brings all instances up to date with prefabs that may have changed since they were saved.
 * Instances whose prefab is missing stay as they are, and so do their overrides.
 */
export function refreshInstances(scene: Scene, links: SavedLinks, prefabs: PrefabLookup): void {
  for (const root of [...scene.objects()].filter(isInstanceRoot)) {
    const prefab = root.prefabLink && prefabs(root.prefabLink.prefab);
    if (prefab) syncInstance(scene, root, prefab, KeptOverrides.fromSaved(root, links));
    else rememberInstance(root, links);
  }
}

/**
 * Brings the components up to date that were placeholders when the scene was opened, and are not
 * anymore, because their package is there now.
 */
export function syncFormerPlaceholders(scene: Scene, prefabs: PrefabLookup): void {
  const isWaiting = (component: Component): boolean =>
    component instanceof PackageComponent && !!component.savedOverrides && !component.problem;
  for (const root of [...scene.objects()].filter(isInstanceRoot)) {
    const prefab = root.prefabLink && prefabs(root.prefabLink.prefab);
    if (!prefab || root.scene !== scene) continue;
    const objects = [...instanceObjects(root).values()];
    if (!objects.some((object) => object.components.some(isWaiting))) continue;
    syncInstance(scene, root, prefab, KeptOverrides.from(findOverrides(root, prefab)));
  }
}

/**
 * The same id every time, so that a prefab that gets an object from a prefab inside it has the
 * same contents each time the project is opened, and instances can refer to that object.
 */
function newObjectId(scene: Scene, root: GameObject, id: string): string {
  const derived = `${root.id}/${id}`;
  return scene.findById(derived) ? createId() : derived;
}

function buildObject(
  data: GameObjectData,
  id: string,
  prefab: Prefab,
  remap: (text: string) => string,
): GameObject {
  const components = data.components.map((c) => remapComponentIds(c, remap));
  const link = { id: prefab.id, object: data.id };
  const [object] = instantiate([
    {
      id,
      name: data.name,
      parent: null,
      enabled: data.enabled,
      tags: data.tags,
      static: data.static,
      sceneIcon: data.sceneIcon,
      // Only to start with: from then on it is up to the instance.
      hierarchyColor: data.hierarchyColor,
      prefab: link,
      components,
    },
  ]);
  return object!;
}

/** Where to put an object among its new siblings: after the one it follows in the prefab. */
function positionIn(
  scene: Scene,
  parent: GameObject,
  data: GameObjectData,
  prefab: Prefab,
  objects: ReadonlyMap<string, GameObject>,
): number {
  let position = 0;
  for (const sibling of prefab.objects) {
    if (sibling.id === data.id) break;
    const object = sibling.parent === data.parent ? objects.get(sibling.id) : undefined;
    if (object?.parent === parent) position = scene.siblingIndex(object) + 1;
  }
  return position;
}

function syncObject(
  object: GameObject,
  data: GameObjectData,
  kept: KeptOverrides,
  remap: (text: string) => string,
): void {
  const isRoot = isInstanceRoot(object);
  if (!isRoot && !kept.has(data.id, 'name')) object.setName(data.name);
  if (!isRoot && !kept.has(data.id, 'enabled')) object.setEnabled(data.enabled ?? true);
  if (!kept.has(data.id, 'tags')) object.setTags(data.tags ?? []);
  if (!kept.has(data.id, 'static')) object.setStatic(data.static ?? null);
  if (!kept.has(data.id, 'sceneIcon')) object.setSceneIcon(parseSceneIcon(data.sceneIcon));

  for (const component of [...object.components]) {
    const isInPrefab = data.components.some((c) => c.type === component.type);
    if (isInPrefab || kept.has(data.id, component.type) || !object.canRemove(component)) continue;
    object.removeComponent(component);
  }

  data.components.forEach((theirs, index) => {
    const { type } = theirs;
    if (kept.has(data.id, type)) return;
    const component = object.getComponentByType(type);
    const expected = remapComponentIds(theirs, remap);
    if (!component) {
      object.addComponent(buildComponent(expected), index);
      return;
    }
    // What the instance changed is only known from its file, so it stays as it is until then.
    if (component instanceof PackageComponent && component.savedOverrides && component.problem) {
      return;
    }
    const isKept = (property: string): boolean =>
      (isRoot && isPlacement(type, property)) ||
      namesOfField(type, property).some((name) => kept.has(data.id, propertyKey(type, name)));
    const [own, target] = readBoth(component, expected);
    const values = new Map<string, unknown>();
    for (const property of new Set([...target.keys(), ...own.keys()])) {
      const source = isKept(property) ? own : target;
      if (source.has(property)) values.set(property, source.get(property));
    }
    writeProperties(component, values);
  });
}

export function buildComponent(data: ComponentData): Component {
  const definition = getComponentDefinition(data.type);
  if (!definition) throw new Error(`Unknown component type "${data.type}"`);
  return definition.fromJSON(data);
}

/**
 * Removes an object that its prefab no longer has. If an object or a component, such as a script, was
 * added to it, the object stays as an ordinary one instead, so nothing the prefab never had gets lost.
 */
function dropObject(scene: Scene, object: GameObject, kept: KeptOverrides): void {
  const objects = new Map([...instanceObjects(object)].map(([id, o]) => [o, id]));
  const hasAdded = [...object.walk()].some((o) => {
    const id = objects.get(o);
    return id === undefined || o.components.some(({ type }) => kept.isAdded(id, type));
  });
  if (!hasAdded) scene.remove(object);
  else for (const o of objects.keys()) connect(o, null);
}

// --- Saved files -------------------------------------------------------------------------------

/** Links to save for a scene that was loaded and refreshed, but not edited. */
function linksAfterRefresh(scene: Scene, saved: SavedLinks): Map<GameObject, PrefabLinkData> {
  const links = new Map<GameObject, PrefabLinkData>();
  for (const object of scene.objects()) {
    const link = object.prefabLink;
    if (!link) continue;
    // What was an override stays one, even if the prefab has the same value now.
    const added = { id: link.prefab, object: link.object, overrides: [] };
    links.set(object, saved.get(object) ?? added);
  }
  return links;
}

/** Brings the instances in a prefab's own objects up to date with the prefabs they come from. */
export function refreshObjects(
  data: readonly GameObjectData[],
  prefabs: PrefabLookup,
): GameObjectData[] {
  const saved = new Map<GameObject, PrefabLinkData>();
  const scene = new Scene();
  for (const root of instantiate(data, { links: saved })) scene.add(root);
  refreshInstances(scene, saved, prefabs);
  const links = linksAfterRefresh(scene, saved);
  return [...scene.objects()].map((object) => serializeGameObject(object, links));
}

/** Reads a scene file and brings the prefab instances in it up to date. */
export function readScene(contents: string, prefabs: PrefabLookup): Scene {
  const links = new Map<GameObject, PrefabLinkData>();
  const scene = deserializeScene(contents, links);
  refreshInstances(scene, links, prefabs);
  return scene;
}

/** Scene file contents, with what each prefab instance overrides. */
export function writeScene(
  scene: Scene,
  scripts: Record<string, ScriptSchema>,
  prefabs: PrefabLookup,
): string {
  return sceneToJSON(scene, scripts, describeLinks(scene.objects(), prefabs));
}

/**
 * Brings the prefab instances in a scene file up to date, without opening it in the editor.
 * Returns the new contents, or null if there is nothing to change.
 * @param schemasFor Attribute types of the scripts in a scene, as far as they are known.
 */
export function refreshSceneFile(
  contents: string,
  prefabs: PrefabLookup,
  schemasFor: (scene: Scene) => Record<string, ScriptSchema>,
): string | null {
  const saved = new Map<GameObject, PrefabLinkData>();
  const scene = deserializeScene(contents, saved);
  let isChanged = false;
  scene.events.on('change', () => (isChanged = true));
  refreshInstances(scene, saved, prefabs);
  if (!isChanged) return null;
  const { scripts } = JSON.parse(contents) as SceneData;
  const schemas = { ...scripts, ...schemasFor(scene) };
  return sceneToJSON(scene, schemas, linksAfterRefresh(scene, saved));
}
