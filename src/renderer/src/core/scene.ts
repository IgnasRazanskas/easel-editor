import {
  sceneSettings,
  type SceneSettings,
} from '../../../main/projects/template/src/easel/lighting.js';
import type { LookColor, SceneIcon } from '../../../shared/object-looks';
import { valuesEqual } from './values';
import type { Component, PropertyChange } from './component';
import { Emitter } from './events';
import type { GameObject, PrefabLink } from './game-object';
import { worldMatrix, worldToLocal } from './world-transform';

/**
 * Everything that can happen to a scene. Each change carries what is needed to reverse it
 * exactly (old values and positions), which is how undo works.
 */
export type SceneChange =
  | { kind: 'settings-changed'; oldValue: SceneSettings; newValue: SceneSettings }
  | { kind: 'object-added'; object: GameObject; parent: GameObject | null; index: number }
  | { kind: 'object-removed'; object: GameObject; parent: GameObject | null; index: number }
  | {
      kind: 'object-moved';
      object: GameObject;
      oldParent: GameObject | null;
      oldIndex: number;
      newParent: GameObject | null;
      newIndex: number;
    }
  | { kind: 'object-renamed'; object: GameObject; oldName: string; newName: string }
  | { kind: 'object-enabled-changed'; object: GameObject; oldValue: boolean; newValue: boolean }
  | {
      kind: 'object-tags-changed';
      object: GameObject;
      oldTags: readonly string[];
      newTags: readonly string[];
    }
  | {
      kind: 'object-static-changed';
      object: GameObject;
      oldValue: boolean | null;
      newValue: boolean | null;
    }
  | {
      kind: 'scene-icon-changed';
      object: GameObject;
      oldIcon: SceneIcon | null;
      newIcon: SceneIcon | null;
    }
  | {
      kind: 'hierarchy-color-changed';
      object: GameObject;
      oldColor: LookColor | null;
      newColor: LookColor | null;
    }
  | {
      kind: 'prefab-link-changed';
      object: GameObject;
      oldLink: PrefabLink | null;
      newLink: PrefabLink | null;
    }
  | { kind: 'component-added'; object: GameObject; component: Component; index: number }
  | { kind: 'component-removed'; object: GameObject; component: Component; index: number }
  | {
      kind: 'component-moved';
      object: GameObject;
      component: Component;
      oldIndex: number;
      newIndex: number;
    }
  | {
      kind: 'component-changed';
      object: GameObject;
      component: Component;
      changes: PropertyChange[];
      source?: unknown;
    };

export interface SceneEvents {
  /**
   * Fired after every change. `object-added` and `object-removed` are fired once for the root of
   * the subtree that was added or removed; walk it to see the descendants.
   */
  change: SceneChange;
}

/** A tree of GameObjects. Owns all hierarchy changes so the tree stays consistent. */
export class Scene {
  readonly events = new Emitter<SceneEvents>();
  private readonly _roots: GameObject[] = [];
  private readonly byId = new Map<string, GameObject>();

  private environment: SceneSettings;
  constructor(
    public name = 'Untitled',
    settings?: unknown,
  ) {
    this.environment = sceneSettings(settings);
  }

  get settings(): SceneSettings {
    return structuredClone(this.environment);
  }

  setSettings(settings: Partial<SceneSettings>): void {
    const oldValue = this.environment;
    const newValue = sceneSettings({ ...oldValue, ...settings });
    if (valuesEqual(oldValue, newValue)) return;
    this.environment = newValue;
    this.notify({ kind: 'settings-changed', oldValue, newValue });
  }

  get roots(): readonly GameObject[] {
    return this._roots;
  }

  /** Every GameObject in hierarchy order, depth first. */
  *objects(): Generator<GameObject> {
    for (const root of this._roots) yield* root.walk();
  }

  get size(): number {
    return this.byId.size;
  }

  findById(id: string): GameObject | undefined {
    return this.byId.get(id);
  }

  /**
   * Adds a GameObject (with its children) to the scene.
   * @param parent Parent inside this scene, or null for the root.
   * @param index Position among the siblings; defaults to the end.
   */
  add(object: GameObject, parent: GameObject | null = null, index?: number): GameObject {
    if (object.scene) throw new Error(`"${object.name}" is already in a scene`);
    if (object.parent) throw new Error(`"${object.name}" still has a parent`);
    if (parent && parent.scene !== this) throw new Error('Parent is not in this scene');
    for (const node of object.walk()) {
      if (this.byId.has(node.id)) throw new Error(`Duplicate GameObject id ${node.id}`);
    }

    const at = this.insert(object, parent, index);
    for (const node of object.walk()) this.byId.set(node.id, node);
    object.setScene(this);
    this.notify({ kind: 'object-added', object, parent, index: at });
    return object;
  }

  /** Removes a GameObject and all its children from the scene. */
  remove(object: GameObject): void {
    if (object.scene !== this) return;
    const parent = object.parent;
    const index = this.extract(object);
    for (const node of object.walk()) this.byId.delete(node.id);
    object.setScene(null);
    this.notify({ kind: 'object-removed', object, parent, index });
  }

  /**
   * Moves a GameObject under a new parent (null for the root) or to a new sibling position.
   * By default it keeps its place in the world, like dragging in Unity's hierarchy.
   * @param options.index Where to insert among the new siblings, counted before the move.
   */
  setParent(
    object: GameObject,
    newParent: GameObject | null,
    options: { index?: number; keepWorldTransform?: boolean } = {},
  ): void {
    if (object.scene !== this) throw new Error(`"${object.name}" is not in this scene`);
    if (newParent && newParent.scene !== this) throw new Error('Parent is not in this scene');
    if (newParent && object.contains(newParent)) {
      throw new Error(`Cannot parent "${object.name}" to itself or one of its children`);
    }

    let index = options.index;
    // Removing the object first shifts later siblings left by one.
    if (index !== undefined && object.parent === newParent && this.siblingIndex(object) < index) {
      index -= 1;
    }
    const keepWorld = options.keepWorldTransform ?? true;
    const world = keepWorld && object.parent !== newParent ? worldMatrix(object) : null;
    this.move(object, newParent, index);
    if (world) object.transform.set(worldToLocal(world, newParent));
  }

  /**
   * @internal Moves an object so it ends up at `index` among its new siblings, keeping its local
   * transform. Used by undo/redo, which records final positions.
   */
  move(object: GameObject, newParent: GameObject | null, index?: number): void {
    const oldParent = object.parent;
    const oldIndex = this.extract(object);
    const newIndex = this.insert(object, newParent, index);
    if (oldParent === newParent && oldIndex === newIndex) return;
    this.notify({ kind: 'object-moved', object, oldParent, oldIndex, newParent, newIndex });
  }

  /** Position of the object among its siblings. */
  siblingIndex(object: GameObject): number {
    return (object.parent ? object.parent.children : this._roots).indexOf(object);
  }

  /** @internal Called by GameObjects and components in this scene. */
  notify(change: SceneChange): void {
    this.events.emit('change', change);
  }

  private insert(object: GameObject, parent: GameObject | null, index?: number): number {
    const siblings = parent ? parent.children : this._roots;
    const at =
      index === undefined ? siblings.length : Math.max(0, Math.min(index, siblings.length));
    if (parent) parent.attachChild(object, at);
    else this._roots.splice(at, 0, object);
    return at;
  }

  private extract(object: GameObject): number {
    const index = this.siblingIndex(object);
    if (object.parent) object.parent.detachChild(object);
    else if (index >= 0) this._roots.splice(index, 1);
    return index;
  }
}
