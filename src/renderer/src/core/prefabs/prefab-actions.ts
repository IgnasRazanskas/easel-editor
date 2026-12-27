import { mergeObjects } from '../../../../shared/merge-objects';
import { PREFAB_FILE_EXTENSION, type ProjectFile } from '../../../../shared/project';
import { remapComponentIds } from '../component';
import { PackageComponent } from '../components/package';
import { TransformComponent } from '../components/transform';
import type { Editor } from '../editor';
import { createId, type GameObject } from '../game-object';
import type { Vec3 } from '../math';
import { Scene } from '../scene';
import { instantiate, serializeSubtree, type GameObjectData } from '../serialization';
import { valuesEqual } from '../values';
import { worldPointToLocal } from '../world-transform';
import {
  buildComponent,
  connect,
  copyObjects,
  createInstance,
  syncFormerPlaceholders,
  syncInstance,
  unpackOnce,
} from './instances';
import {
  compareObject,
  describeLinks,
  findOverrides,
  instanceObjects,
  instanceRoot,
  isInstanceRoot,
  KeptOverrides,
  overrideKey,
  recallLinks,
  rememberInstance,
  readProperties,
  toInstanceIds,
  writeProperties,
  type ObjectOverride,
  type Override,
} from './overrides';
import { Prefab, PrefabError, prefabNameFromPath } from './prefab';
import type { PrefabChange, PrefabLibrary } from './prefab-library';

/**
 * Everything the editor can do with prefabs. Like the other edits, each call is one undo step.
 * Undoing a change to a prefab also changes it back in its file; undoing the creation of a prefab
 * disconnects the object from it but leaves the file.
 */
export class PrefabActions {
  constructor(private readonly editor: Editor) {}

  private get library(): PrefabLibrary {
    return this.editor.library.prefabs;
  }

  // --- Looking at instances --------------------------------------------------------------

  /** The prefab an object comes from. Undefined if there is none, or if it is missing. */
  prefabOf(object: GameObject): Prefab | undefined {
    return object.prefabLink ? this.library.find(object.prefabLink.prefab) : undefined;
  }

  /**
   * Everything changed on the prefab instance that `object` is part of, apart from what is only known
   * from its file, because the package of a component is missing. That stays as it is.
   */
  overridesOf(object: GameObject): Override[] {
    const root = instanceRoot(object);
    const prefab = this.prefabOf(object);
    return root && prefab ? findOverrides(root, prefab).filter(isComparable) : [];
  }

  /** What a single object overrides, as keys like `name` and `camera.fov`. */
  overriddenKeys(object: GameObject): Set<string> {
    return new Set(this.ownOverrides(object).map(overrideKey));
  }

  /** The overrides of a single object, without those of its children. */
  ownOverrides(object: GameObject): ObjectOverride[] {
    const root = instanceRoot(object);
    const data = object.prefabLink && this.prefabOf(object)?.find(object.prefabLink.object);
    if (!root || !data) return [];
    return compareObject(object, data, toInstanceIds(instanceObjects(root))).filter(isComparable);
  }

  // --- Prefab files ----------------------------------------------------------------------

  /**
   * Takes over the project's prefab files, and updates the open scene to them, and the prefab open
   * in prefab mode, which keeps its unsaved changes. If that prefab is gone, it is left without
   * saving, as by going back.
   */
  load(files: readonly ProjectFile[]): string[] {
    const { changes, problems } = this.library.load(files);
    const wasDirty = this.editor.focus?.dirty ?? false;
    for (const [scene, history] of this.editor.openScenes()) {
      history.transact('Update Prefabs', () => {
        this.syncScene(changes, scene);
        syncFormerPlaceholders(scene, this.library.find);
      });
    }
    const focus = this.editor.focus;
    if (focus && !this.library.find(focus.prefab)) {
      this.editor.closePrefab();
      problems.push(`${focus.root.name} was deleted, so its changes in prefab mode were dropped.`);
    }
    for (const { before, after } of changes) {
      if (before && after && after.id === focus?.prefab) this.followOpen(before, after, wasDirty);
    }
    return problems;
  }

  /** Brings the prefab open in prefab mode up to date with its file, so saving keeps what is new. */
  private followOpen(before: Prefab, after: Prefab, isDirty: boolean): void {
    const { root } = this.editor.focus!;
    const ids = new Map([...root.walk()].map((object) => [object, object.id]));
    const mine = this.toPrefabObjects(root, ids, after.name);
    const objects = isDirty ? mergeObjects(before.objects, mine, after.objects) : after.objects;
    if (valuesEqual(mine, objects)) return;
    this.editor.replaceOpenPrefab(after, objects, isDirty);
  }

  /** The prefab open in prefab mode. Undefined while the scene is shown, or if it is missing. */
  focused(): Prefab | undefined {
    const focus = this.editor.focus;
    return focus ? this.library.find(focus.prefab) : undefined;
  }

  /**
   * Saves the prefab that is open in prefab mode, and brings its instances in the scene up to
   * date. Undo cannot take that back, neither in prefab mode nor in the scene: there it goes on
   * with the changes that were made before.
   */
  saveOpen(): Prefab {
    const focus = this.editor.focus;
    if (!focus) throw new PrefabError('No prefab is open.');
    const prefab = this.library.find(focus.prefab);
    if (!prefab) throw new PrefabError(`${focus.root.name} was deleted.`);
    this.assertCanWrite(prefab.path);
    this.assertCanContain(prefab, [focus.root]);
    // Its objects have the ids of the prefab already.
    const ids = new Map([...focus.root.walk()].map((object) => [object, object.id]));
    const objects = this.toPrefabObjects(focus.root, ids, prefab.name);
    const changes = this.library.update(new Prefab(prefab.path, objects));
    this.editor.changeSceneUntracked((scene) => this.syncScene(changes, scene));
    this.editor.markPrefabSaved();
    return this.library.find(prefab.id) ?? prefab;
  }

  /**
   * Adds a prefab to the scene. In prefab mode, it cannot go into the open prefab if that would
   * put the open prefab inside itself.
   * @param options.worldPosition Where to place it; defaults to the parent's origin.
   */
  instantiate(
    prefab: Prefab,
    options: { parent?: GameObject | null; worldPosition?: Vec3; select?: boolean } = {},
  ): GameObject {
    const open = this.focused();
    if (open) this.assertCanHold(open, prefab.id, prefab.name);
    return this.editor.history.transact(`Add ${prefab.name}`, () => {
      const object = createInstance(prefab);
      const parent = this.editor.parentFor(options.parent ?? null);
      if (options.worldPosition) {
        object.transform.setPosition(worldPointToLocal(options.worldPosition, parent));
      }
      return this.editor.addNew(object, parent, undefined, options.select);
    });
  }

  // --- Creating prefabs ------------------------------------------------------------------

  /**
   * Saves an object with its children as a new prefab and turns it into an instance of that. If
   * it was an instance, it is disconnected from its old prefab first.
   *
   * An object inside an instance stays as it is, because that instance still needs it.
   */
  create(object: GameObject, folder: string): Prefab {
    this.assertNotOpenRoot(object);
    const { find } = this.library;
    const path = this.newPath(folder, object.name);
    return this.editor.history.transact('Create Prefab', () => {
      const isPartOfOther = object.prefabLink !== null && !isInstanceRoot(object);
      const source = isPartOfOther ? this.copyOf(object) : object;
      while (source.prefabLink) unpackOnce(source, find);
      return this.save(source, path);
    });
  }

  /** Saves a prefab instance, with its overrides, as a variant and makes it an instance of that. */
  createVariant(root: GameObject, folder: string): Prefab {
    this.assertNotOpenRoot(root);
    const prefab = this.requirePrefab(root);
    const path = this.newPath(folder, `${prefab.name} Variant`);
    return this.editor.history.transact('Create Prefab Variant', () => this.save(root, path));
  }

  /** Creates a variant that does not change anything yet, without an instance in the scene. */
  createVariantOf(prefab: Prefab, folder: string): Prefab {
    return this.save(createInstance(prefab), this.newPath(folder, `${prefab.name} Variant`));
  }

  /**
   * Replaces what is in a prefab by an object with its children, which becomes an instance of it.
   * Other instances follow; objects are recognised by their names. An instance of the prefab
   * itself is the simplest case: all of its overrides are applied.
   */
  replace(prefab: Prefab, object: GameObject): void {
    this.assertNotInPrefabMode();
    if (object.prefabLink?.prefab === prefab.id && isInstanceRoot(object)) {
      this.apply(object);
      return;
    }
    if (object.prefabLink && !isInstanceRoot(object)) {
      throw new PrefabError(
        `${object.name} is part of another prefab instance. Unpack that one first.`,
      );
    }
    this.assertCanContain(prefab, [object]);
    this.editor.history.transact('Replace Prefab', () => {
      const ids = matchObjects(object, prefab);
      const objects = this.toPrefabObjects(object, ids, prefab.name);
      this.change(new Prefab(prefab.path, objects), object, ids);
    });
  }

  // --- Overrides -------------------------------------------------------------------------

  /** Writes overrides of an instance into its prefab, and so into all of its other instances. */
  apply(object: GameObject, overrides = this.overridesOf(object)): void {
    this.assertNotInPrefabMode();
    const prefab = this.requirePrefab(object);
    const root = instanceRoot(object);
    if (!root || overrides.length === 0) return;
    const added = overrides.flatMap((o) => (o.kind === 'object-added' ? o.object : []));
    this.assertCanContain(prefab, added);
    this.editor.history.transact(`Apply to ${prefab.name}`, () => {
      const ids = new Map(added.flatMap((o) => [...o.walk()]).map((o) => [o, createId()]));
      const objects = this.withOverrides(prefab, root, overrides, ids);
      this.change(new Prefab(prefab.path, objects), root, ids);
    });
  }

  /** Takes overrides of an instance back, so it matches its prefab again. */
  revert(object: GameObject, overrides = this.overridesOf(object)): void {
    const prefab = this.requirePrefab(object);
    const root = instanceRoot(object);
    if (!root || overrides.length === 0) return;
    const { scene, history } = this.editor;
    history.transact(`Revert to ${prefab.name}`, () => {
      const reverted = new Set(overrides.map(identify));
      const kept = findOverrides(root, prefab).filter((o) => !reverted.has(identify(o)));
      for (const o of overrides) if (o.kind === 'object-added') scene.remove(o.object);
      syncInstance(scene, root, prefab, KeptOverrides.from(kept));
    });
  }

  /**
   * Disconnects an instance from its prefab.
   * @param completely Also disconnect it from the prefabs inside its prefab.
   */
  unpack(object: GameObject, completely = false): void {
    const root = instanceRoot(object);
    if (!root) return;
    const { find } = this.library;
    this.editor.history.transact('Unpack Prefab', () => {
      unpackOnce(root, find);
      if (!completely) return;
      for (const node of root.walk()) while (node.prefabLink) unpackOnce(node, find);
    });
  }

  // --- Internals -------------------------------------------------------------------------

  private requirePrefab(object: GameObject): Prefab {
    const prefab = this.prefabOf(object);
    if (!prefab) throw new PrefabError(`The prefab of ${object.name} is missing.`);
    return prefab;
  }

  /** Throws if a prefab would end up inside itself, which could never be built. */
  private assertCanContain(prefab: Prefab, objects: readonly GameObject[]): void {
    for (const node of objects.flatMap((o) => [...o.walk()])) {
      const id = node.prefabLink?.prefab;
      if (id !== undefined) this.assertCanHold(prefab, id, node.name);
    }
  }

  /** Throws if an instance of the prefab with this id cannot be in `prefab`. */
  private assertCanHold(prefab: Prefab, id: string, name: string): void {
    if (id !== prefab.id && !this.library.dependsOn(id, prefab.id)) return;
    const inner = this.library.find(id)?.name ?? name;
    throw new PrefabError(
      id === prefab.id
        ? `${prefab.name} cannot contain itself.`
        : `${prefab.name} cannot contain ${inner}, because ${inner} is made from it.`,
    );
  }

  /** Throws for the prefabs of a downloaded version of a package. */
  private assertCanWrite(path: string): void {
    const reason = this.editor.library.readOnlyReason(path);
    if (reason !== null) throw new PrefabError(reason);
  }

  /**
   * Writing into another prefab right away would not wait for the open one to be saved, and its
   * instances in the scene would not follow.
   */
  private assertNotInPrefabMode(): void {
    if (!this.editor.focus) return;
    throw new PrefabError(
      'Changes cannot be applied to another prefab in prefab mode. Open that prefab to change it.',
    );
  }

  /** The root of the open prefab is what the prefab is; it cannot become another one. */
  private assertNotOpenRoot(object: GameObject): void {
    if (!this.editor.isPrefabRoot(object)) return;
    throw new PrefabError(`${object.name} is the prefab that is open. Select an object inside it.`);
  }

  /** Saves an object as a new prefab and connects it. The object does not have to be in a scene. */
  private save(root: GameObject, path: string): Prefab {
    this.assertCanWrite(path);
    const ids = new Map([...root.walk()].map((o) => [o, createId()]));
    const prefab = new Prefab(path, this.toPrefabObjects(root, ids, prefabNameFromPath(path)));
    this.library.add(prefab);
    link(prefab, ids);
    return prefab;
  }

  /**
   * Changes a prefab to contain what `source` is now.
   * @param ids Objects of `source` that were not connected to the prefab yet.
   */
  private change(prefab: Prefab, source: GameObject, ids: ReadonlyMap<GameObject, string>): void {
    this.assertCanWrite(prefab.path);
    const { library } = this;
    const changes = library.update(prefab);
    this.editor.history.recordExternal(
      () => library.restore(changes, 'before'),
      () => library.restore(changes, 'after'),
    );
    link(prefab, ids);
    this.syncScene(changes, this.editor.scene, source);
  }

  /** @param upToDate An instance the changes came from, which needs no update. */
  private syncScene(changes: readonly PrefabChange[], scene: Scene, upToDate?: GameObject): void {
    const roots = [...scene.objects()].filter((o) => isInstanceRoot(o) && o !== upToDate);
    for (const { before, after } of changes) {
      for (const root of roots) {
        // An update can remove an instance that was inside another one.
        if (root.prefabLink?.prefab !== (after ?? before)?.id || root.scene !== scene) continue;
        if (before && after) {
          syncInstance(scene, root, after, KeptOverrides.from(findOverrides(root, before)));
        } else if (before) {
          rememberInstance(
            root,
            describeLinks(instanceObjects(root).values(), () => before),
          );
        } else if (after) {
          // It is back, for example because its package is.
          const links = recallLinks(root);
          if (links.has(root))
            syncInstance(scene, root, after, KeptOverrides.fromSaved(root, links));
        }
      }
    }
  }

  /** The contents of a prefab after writing overrides of an instance into it. */
  private withOverrides(
    prefab: Prefab,
    root: GameObject,
    overrides: readonly Override[],
    added: ReadonlyMap<GameObject, string>,
  ): GameObjectData[] {
    // Edit the prefab like a scene of its own, in which objects have the ids of the prefab.
    const scene = new Scene();
    for (const object of instantiate(prefab.objects)) scene.add(object);
    const ids = new Map([...instanceObjects(root)].map(([id, object]) => [object, id]));
    for (const [object, id] of added) ids.set(object, id);
    const remap = this.toPrefabIds(ids);
    const inPrefab = (object: GameObject): GameObject | undefined =>
      scene.findById(ids.get(object) ?? '');

    // Objects first, because attributes can refer to them.
    for (const override of overrides) {
      if (override.kind !== 'object-added') continue;
      const { object } = override;
      const parent = object.parent && inPrefab(object.parent);
      const [copy] = instantiate(this.toPrefabObjects(object, ids));
      if (parent && copy) scene.add(copy, parent, object.parent?.children.indexOf(object));
    }
    for (const override of overrides) {
      if (override.kind === 'object-added') continue;
      if (override.kind === 'object-removed') {
        const removed = scene.findById(override.object);
        if (removed) scene.remove(removed);
        continue;
      }
      const target = inPrefab(override.object);
      if (target) copyOverride(override, target, remap);
    }
    const [result] = scene.roots;
    return result ? this.serialize(result) : [];
  }

  /**
   * Objects as they are saved in a prefab.
   * @param ids Their ids in the prefab.
   * @param rootName Set for the root of the prefab, which has the prefab's name and no position.
   */
  private toPrefabObjects(
    top: GameObject,
    ids: ReadonlyMap<GameObject, string>,
    rootName?: string,
  ): GameObjectData[] {
    const remap = this.toPrefabIds(ids);
    const byOwnId = new Map([...ids].map(([object, id]) => [object.id, id]));
    return this.serialize(top).map((data) => {
      const isRoot = data.parent === null && rootName !== undefined;
      const object: GameObjectData = {
        ...data,
        id: byOwnId.get(data.id) ?? data.id,
        parent: data.parent && (byOwnId.get(data.parent) ?? null),
        name: isRoot ? rootName : data.name,
        components: data.components.map((c) =>
          isRoot && c.type === TransformComponent.type
            ? { ...c, position: [0, 0, 0] }
            : remapComponentIds(c, remap),
        ),
      };
      // Whether the root is on is up to each instance, like its name and position.
      if (isRoot) delete object.enabled;
      return object;
    });
  }

  /**
   * Attributes cannot refer to objects outside of the prefab, so those become empty. In prefab
   * mode, those can also be objects of the scene, which were copied along.
   */
  private toPrefabIds(ids: ReadonlyMap<GameObject, string>): (text: string) => string | null {
    const byOwnId = new Map([...ids].map(([object, id]) => [object.id, id]));
    const { scene, documentScene } = this.editor;
    const isOutside = (id: string): boolean =>
      scene.findById(id) !== undefined || documentScene.findById(id) !== undefined;
    return (text) => byOwnId.get(text) ?? (isOutside(text) ? null : text);
  }

  private serialize(root: GameObject): GameObjectData[] {
    return serializeSubtree(root, describeLinks(root.walk(), this.library.find));
  }

  private copyOf(object: GameObject): GameObject {
    const [copy] = copyObjects(this.serialize(object), this.library.find);
    return copy!;
  }

  /** A file in `folder` that does not exist yet: `Enemy.prefab.json`, `Enemy 1.prefab.json`, … */
  private newPath(folder: string, name: string): string {
    const { assets } = this.editor.library;
    // Windows and macOS do not tell `enemy` and `Enemy` apart.
    const taken = new Set([...assets, ...this.library.all].map((a) => a.path.toLowerCase()));
    const base = (folder ? `${folder}/` : '') + toFileName(name);
    for (let n = 0; ; n += 1) {
      const path = `${base}${n > 0 ? ` ${n}` : ''}.${PREFAB_FILE_EXTENSION}`;
      if (!taken.has(path.toLowerCase())) return path;
    }
  }
}

/**
 * Changes an object of a prefab the way an instance overrides it.
 * @param remap Turns ids of the instance's objects into those of the prefab's.
 */
function copyOverride(
  override: ObjectOverride,
  target: GameObject,
  remap: (text: string) => string | null,
): void {
  if (override.kind === 'name') {
    target.setName(override.object.name);
    return;
  }
  if (override.kind === 'enabled') {
    target.setEnabled(override.object.enabled);
    return;
  }
  if (override.kind === 'tags') {
    target.setTags(override.object.tags);
    return;
  }
  if (override.kind === 'static') {
    target.setStatic(override.object.static);
    return;
  }
  if (override.kind === 'sceneIcon') {
    target.setSceneIcon(override.object.sceneIcon);
    return;
  }
  // The checks above do not narrow a member whose kind is one of several.
  if (!('component' in override)) return;
  const source = override.object.getComponentByType(override.component);
  const data = source && remapComponentIds(source.allProperties(), remap);
  const component = target.getComponentByType(override.component);
  switch (override.kind) {
    case 'component-added':
      if (data && !component) target.addComponent(buildComponent(data));
      break;
    case 'component-removed':
      if (component) target.removeComponent(component);
      break;
    case 'property': {
      if (!data || !component) break;
      const { property } = override;
      const values = readProperties(component.allProperties());
      const own = readProperties(data);
      if (own.has(property)) values.set(property, own.get(property));
      else values.delete(property);
      writeProperties(component, values);
      break;
    }
  }
}

/** Connects objects to the objects of a prefab with these ids. */
function link(prefab: Prefab, ids: ReadonlyMap<GameObject, string>): void {
  for (const [object, id] of ids) connect(object, { prefab: prefab.id, object: id });
}

/** False for a change of a placeholder that nobody can compare with the prefab. */
function isComparable(override: Override): boolean {
  if (override.kind !== 'property') return true;
  const component = override.object.getComponentByType(override.component);
  return !(component instanceof PackageComponent && component.savedOverrides);
}

/** Tells overrides apart, also when they were looked up at different times. */
function identify(override: Override): string {
  if (override.kind === 'object-added') return `+${override.object.id}`;
  if (override.kind === 'object-removed') return `-${override.object}`;
  return `${override.object.id} ${overrideKey(override)}`;
}

/** Gives objects the ids of the prefab's objects with the same name in the same place. */
function matchObjects(root: GameObject, prefab: Prefab): Map<GameObject, string> {
  const ids = new Map<GameObject, string>();
  const visit = (object: GameObject, id: string | undefined): void => {
    ids.set(object, id ?? createId());
    const candidates = prefab.objects.filter((o) => id !== undefined && o.parent === id);
    for (const child of object.children) {
      const index = candidates.findIndex((c) => c.name === child.name);
      const [match] = index < 0 ? [] : candidates.splice(index, 1);
      visit(child, match?.id);
    }
  };
  visit(root, prefab.id);
  return ids;
}

/** Replaces what is not allowed in file names on some system. */
function toFileName(name: string): string {
  const allowed = name.replace(/[<>:"/\\|?*\p{Cc}]/gu, '_').replace(/[. ]+$/, '');
  return allowed.trim() || 'Prefab';
}
