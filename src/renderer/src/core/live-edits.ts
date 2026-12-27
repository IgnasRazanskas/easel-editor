import {
  MADE_BY_SCRIPT,
  type ComponentEdit,
  type LiveEdits,
  type LiveObject,
  type LiveOrder,
  type ObjectEdit,
} from '../../../shared/live-game';
import type { Component, PropertyChange } from './component';
import { PackageComponent } from './components/package';
import { ScriptComponent } from './components/script';
import { TransformComponent } from './components/transform';
import type { GameObject } from './game-object';
import type { Scene, SceneChange } from './scene';
import { serializeGameObject } from './serialization';
import { valuesEqual } from './values';

/** What was changed in a component: its fields, and the parts of those that have some. */
type ChangedFields = Map<string, Set<string>>;

interface ChangedObject {
  /** It was added or deleted, maybe both. */
  isReplaced: boolean;
  fields: Set<'name' | 'enabled' | 'tags' | 'static' | 'parent' | 'order'>;
  /** By their type. Null for components that were added or removed. */
  components: Map<string, ChangedFields | null>;
}

/**
 * Collects what the user changes in a running game until it can be sent there. It only remembers what
 * was changed, not the values: only the last ones count.
 */
export class LiveEditLog {
  private objects = new Map<string, ChangedObject>();
  private orders = new Set<string | null>();
  private assets = new Map<string, unknown>();

  get isEmpty(): boolean {
    return this.objects.size + this.orders.size + this.assets.size === 0;
  }

  /** Whether an object was changed, or what is in it was put into another order. Null is the top. */
  has(id: string | null): boolean {
    return this.orders.has(id) || (id !== null && this.objects.has(id));
  }

  /** The ids of the objects that were changed. */
  get objectIds(): Iterable<string> {
    return this.objects.keys();
  }

  clear(): void {
    this.objects.clear();
    this.orders.clear();
    this.assets.clear();
  }

  recordAsset(path: string, contents: unknown): void {
    this.assets.set(path, contents);
  }

  record(change: SceneChange): void {
    switch (change.kind) {
      case 'object-added':
      case 'object-removed':
        for (const { id } of change.object.walk()) this.changed(id).isReplaced = true;
        if (change.kind === 'object-added') this.orders.add(change.parent?.id ?? null);
        break;
      case 'object-moved':
        if (change.oldParent !== change.newParent) this.field(change.object, 'parent');
        this.orders.add(change.newParent?.id ?? null);
        break;
      case 'object-renamed':
        this.field(change.object, 'name');
        break;
      case 'object-enabled-changed':
        this.field(change.object, 'enabled');
        break;
      case 'object-tags-changed':
        this.field(change.object, 'tags');
        break;
      case 'object-static-changed':
        this.field(change.object, 'static');
        break;
      case 'component-added':
      case 'component-removed':
        this.changed(change.object.id).components.set(change.component.type, null);
        this.field(change.object, 'order');
        break;
      case 'component-moved':
        this.field(change.object, 'order');
        break;
      case 'component-changed':
        this.recordComponent(change.object, change.component, change.changes);
        break;
      // The game has nothing of the others.
    }
  }

  private recordComponent(
    { id }: GameObject,
    component: Component,
    changes: readonly PropertyChange[],
  ): void {
    const { components } = this.changed(id);
    const known = components.get(component.type);
    if (known === null) return; // all of it is sent anyway
    const fields = known ?? new Map<string, Set<string>>();
    components.set(component.type, fields);
    for (const { property, oldValue, newValue } of changes) {
      const parts = differences(oldValue, newValue);
      // What a package's component stores is one property here.
      if (component instanceof PackageComponent) {
        for (const name of parts) fields.set(name, new Set());
      } else {
        fields.set(property, new Set([...(fields.get(property) ?? []), ...parts]));
      }
    }
  }

  private changed(id: string): ChangedObject {
    let object = this.objects.get(id);
    if (!object) {
      object = { isReplaced: false, fields: new Set(), components: new Map() };
      this.objects.set(id, object);
    }
    return object;
  }

  private field(
    { id }: GameObject,
    name: 'name' | 'enabled' | 'tags' | 'static' | 'parent' | 'order',
  ): void {
    this.changed(id).fields.add(name);
  }

  /**
   * What to send now. Afterwards, nothing is remembered anymore.
   * @param scene The objects as they should be.
   * @param inGame The ids of the objects that the game has. It is brought up to date.
   */
  take(scene: Scene, inGame: Set<string>): LiveEdits | undefined {
    if (this.isEmpty) return undefined;
    const removed: string[] = [];
    const changed: ObjectEdit[] = [];
    const added = new Set<string>();
    const later = new Map<string, ChangedObject>();
    for (const [id, change] of this.objects) {
      const object = scene.findById(id);
      if (!object || (change.isReplaced && inGame.has(id))) {
        if (inGame.delete(id)) removed.push(id);
        // It was deleted and brought back, so it goes first and is added again next time.
        if (object) later.set(id, change);
      } else if (!inGame.has(id)) added.add(id);
      else changed.push(objectEdit(object, change));
    }
    const orders: LiveOrder[] = [];
    for (const parent of this.orders) {
      const siblings = parent === null ? scene.roots : scene.findById(parent)?.children;
      if (!siblings || (parent !== null && added.has(parent))) continue;
      orders.push({ parent, children: siblings.map(({ id }) => id) });
    }
    const assets = [...this.assets].map(([path, contents]) => ({ path, contents }));
    this.clear();
    this.objects = later;
    // Parents come before what is in them.
    const objects = added.size === 0 ? [] : [...scene.objects()].filter(({ id }) => added.has(id));
    for (const id of added) inGame.add(id);
    return {
      ...(objects.length > 0 ? { added: objects.map(liveObject) } : {}),
      ...(removed.length > 0 ? { removed } : {}),
      ...(changed.length > 0 ? { changed } : {}),
      ...(orders.length > 0 ? { orders } : {}),
      ...(assets.length > 0 ? { assets } : {}),
    };
  }
}

/** An object as the game gets it, without what only the editor knows. */
function liveObject(object: GameObject): LiveObject {
  const { components, ...others } = serializeGameObject(object);
  const data: Record<string, unknown> = {
    ...others,
    // The mesh that a script made is gone with the object that had it.
    components: components.filter((component) => component['mesh'] !== MADE_BY_SCRIPT),
  };
  for (const key of ['prefab', 'sceneIcon', 'hierarchyColor']) delete data[key];
  return data as LiveObject;
}

function objectEdit(object: GameObject, { fields, components }: ChangedObject): ObjectEdit {
  const edits = [...components].map(([type, changed]): [string, ComponentEdit | null] => {
    const component = object.getComponentByType(type);
    if (!component) return [type, null];
    return [type, componentEdit(component, changed)];
  });
  return {
    id: object.id,
    ...(fields.has('name') ? { name: object.name } : {}),
    ...(fields.has('enabled') ? { enabled: object.enabled } : {}),
    ...(fields.has('tags') ? { tags: [...object.tags] } : {}),
    ...(fields.has('static') ? { static: object.static } : {}),
    ...(fields.has('parent') ? { parent: object.parent?.id ?? null } : {}),
    ...(edits.length > 0 ? { components: Object.fromEntries(edits) } : {}),
    ...(fields.has('order') ? { order: object.components.map(({ type }) => type) } : {}),
  };
}

function componentEdit(component: Component, changed: ChangedFields | null): ComponentEdit {
  const data: Record<string, unknown> = { ...component.toJSON() };
  delete data['type'];
  if (changed === null) return { isNew: true, set: data };
  const edit: Required<Pick<ComponentEdit, 'set' | 'unset'>> & ComponentEdit = {
    set: {},
    unset: [],
  };
  for (const [field, parts] of changed) {
    const value = data[field];
    if (component instanceof ScriptComponent && field === 'attributes') {
      const { attributes } = component;
      const names = [...parts];
      edit.attributes = {
        set: Object.fromEntries(
          names.flatMap((name) => (name in attributes ? [[name, attributes[name]]] : [])),
        ),
        unset: names.filter((name) => !(name in attributes)),
      };
    } else if (component instanceof TransformComponent && Array.isArray(value)) {
      // The angles of a rotation belong together. Of the others, the game can be changing the rest.
      const isWhole = field === 'rotation';
      edit.set[field] = value.map((n: unknown, i) => (isWhole || parts.has(String(i)) ? n : null));
    } else if (value === undefined) edit.unset.push(field);
    else edit.set[field] = value;
  }
  return edit;
}

/** The keys or places in two values that are not the same. None if they do not have any. */
function differences(a: unknown, b: unknown): string[] {
  if (typeof a !== 'object' || typeof b !== 'object' || a === null || b === null) return [];
  const [before, after] = [a, b] as Record<string, unknown>[];
  const keys = new Set([...Object.keys(before!), ...Object.keys(after!)]);
  return [...keys].filter((key) => !valuesEqual(before![key], after![key]));
}
