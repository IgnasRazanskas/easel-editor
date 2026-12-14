import type { Component } from './component';
import { Emitter } from './events';
import type { GameObject } from './game-object';
import { worldMatrix, worldToLocal } from './world-transform';

export type SceneChange =
  | { kind: 'object-added'; object: GameObject }
  | { kind: 'object-removed'; object: GameObject; parent: GameObject | null }
  | {
      kind: 'object-moved';
      object: GameObject;
      oldParent: GameObject | null;
      newParent: GameObject | null;
    }
  | { kind: 'object-renamed'; object: GameObject }
  | { kind: 'component-added'; object: GameObject; component: Component }
  | { kind: 'component-removed'; object: GameObject; component: Component }
  | { kind: 'component-changed'; object: GameObject; component: Component; source?: unknown };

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

  constructor(public name = 'Untitled') {}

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

    this.insert(object, parent, index);
    for (const node of object.walk()) this.byId.set(node.id, node);
    object.setScene(this);
    this.notify({ kind: 'object-added', object });
    return object;
  }

  /** Removes a GameObject and all its children from the scene. */
  remove(object: GameObject): void {
    if (object.scene !== this) return;
    const parent = object.parent;
    this.extract(object);
    for (const node of object.walk()) this.byId.delete(node.id);
    object.setScene(null);
    this.notify({ kind: 'object-removed', object, parent });
  }

  /**
   * Moves a GameObject under a new parent (null for the root) or to a new sibling position.
   * By default it keeps its place in the world, like dragging in Unity's hierarchy.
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

    const keepWorld = options.keepWorldTransform ?? true;
    const world = keepWorld ? worldMatrix(object) : null;
    const oldParent = object.parent;
    const oldSiblings = oldParent ? oldParent.children : this._roots;
    let index = options.index;
    // Removing the object first shifts later siblings left by one.
    if (index !== undefined && oldParent === newParent && oldSiblings.indexOf(object) < index) {
      index -= 1;
    }

    this.extract(object);
    this.insert(object, newParent, index);
    if (world) object.transform.set(worldToLocal(world, newParent));
    this.notify({ kind: 'object-moved', object, oldParent, newParent });
  }

  /** Position of the object among its siblings. */
  siblingIndex(object: GameObject): number {
    return (object.parent ? object.parent.children : this._roots).indexOf(object);
  }

  /** @internal Called by GameObjects and components in this scene. */
  notify(change: SceneChange): void {
    this.events.emit('change', change);
  }

  private insert(object: GameObject, parent: GameObject | null, index?: number): void {
    const siblings = parent ? parent.children : this._roots;
    const at =
      index === undefined ? siblings.length : Math.max(0, Math.min(index, siblings.length));
    if (parent) parent.attachChild(object, at);
    else this._roots.splice(at, 0, object);
  }

  private extract(object: GameObject): void {
    if (object.parent) {
      object.parent.detachChild(object);
    } else {
      const i = this._roots.indexOf(object);
      if (i >= 0) this._roots.splice(i, 1);
    }
  }
}
