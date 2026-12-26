import { sameSceneIcon, type LookColor, type SceneIcon } from '../../../shared/object-looks';
import { normalizeTags } from '../../../shared/tags';
import type { Component, PropertyChange } from './component';
import { TransformComponent } from './components/transform';
import { getComponentDefinition } from './components/registry';
import type { Scene } from './scene';

let fallbackCounter = 0;
export function createId(): string {
  if (typeof globalThis.crypto?.randomUUID === 'function') return globalThis.crypto.randomUUID();
  fallbackCounter += 1;
  return `go-${Date.now().toString(36)}-${fallbackCounter.toString(36)}`;
}

/** Connects a GameObject to the object of a prefab it was made from. */
export interface PrefabLink {
  /** Id of the prefab, which is the id of its root object. */
  readonly prefab: string;
  /** Id of the object in the prefab. */
  readonly object: string;
}

export interface GameObjectOptions {
  id?: string;
  enabled?: boolean;
  tags?: readonly string[];
  static?: boolean | null;
  sceneIcon?: SceneIcon | null;
  hierarchyColor?: LookColor | null;
  transform?: TransformComponent;
  prefabLink?: PrefabLink | null;
}

/**
 * A node in the scene hierarchy. Holds a list of components; the first is always its Transform,
 * which cannot be removed.
 *
 * Hierarchy changes (parenting, adding to and removing from a scene) go through {@link Scene}.
 */
export class GameObject {
  readonly id: string;
  readonly transform: TransformComponent;

  private _name: string;
  private _enabled: boolean;
  private _tags: readonly string[];
  private _static: boolean | null;
  private _sceneIcon: SceneIcon | null;
  private _hierarchyColor: LookColor | null;
  private _parent: GameObject | null = null;
  private readonly _children: GameObject[] = [];
  private readonly _components: Component[] = [];
  private _scene: Scene | null = null;
  private _prefabLink: PrefabLink | null;

  constructor(name = 'GameObject', options: GameObjectOptions = {}) {
    this.id = options.id ?? createId();
    this._name = name;
    this._enabled = options.enabled ?? true;
    this._tags = normalizeTags(options.tags ?? []);
    this._static = options.static ?? null;
    this._sceneIcon = options.sceneIcon ?? null;
    this._hierarchyColor = options.hierarchyColor ?? null;
    this._prefabLink = options.prefabLink ?? null;
    this.transform = options.transform ?? new TransformComponent();
    this.transform.setOwner(this);
    this._components.push(this.transform);
  }

  get name(): string {
    return this._name;
  }

  setName(name: string): void {
    if (name === this._name) return;
    const oldName = this._name;
    this._name = name;
    this._scene?.notify({ kind: 'object-renamed', object: this, oldName, newName: name });
  }

  /** False if the object was switched off itself. Its children are off too, see below. */
  get enabled(): boolean {
    return this._enabled;
  }

  /** True when the object and everything above it is enabled, which is when it is active. */
  get enabledInHierarchy(): boolean {
    return this._enabled && (this._parent?.enabledInHierarchy ?? true);
  }

  /** Switching an object off also turns off its children, without changing their own setting. */
  setEnabled(enabled: boolean): void {
    if (enabled === this._enabled) return;
    this._enabled = enabled;
    this._scene?.notify({
      kind: 'object-enabled-changed',
      object: this,
      oldValue: !enabled,
      newValue: enabled,
    });
  }

  /** Text labels that scripts find the object by, with `entity.findByTag`. */
  get tags(): readonly string[] {
    return this._tags;
  }

  hasTag(tag: string): boolean {
    return this._tags.includes(tag);
  }

  /** Replaces the tags. Spaces around them are dropped, as are empty tags and repeated ones. */
  setTags(tags: readonly string[]): void {
    const next = normalizeTags(tags);
    if (next.length === this._tags.length && next.every((tag, i) => tag === this._tags[i])) return;
    const oldTags = this._tags;
    this._tags = next;
    this._scene?.notify({ kind: 'object-tags-changed', object: this, oldTags, newTags: next });
  }

  /**
   * Whether it was said of this object itself that it never moves. Null if it is like the object that
   * it is in, which {@link isStatic} knows.
   */
  get static(): boolean | null {
    return this._static;
  }

  setStatic(value: boolean | null): void {
    const oldValue = this._static;
    if (value === oldValue) return;
    this._static = value;
    this._scene?.notify({ kind: 'object-static-changed', object: this, oldValue, newValue: value });
  }

  /** True if the object never moves, so that the game can merge its mesh with others. */
  get isStatic(): boolean {
    return this._static ?? this._parent?.isStatic ?? false;
  }

  /** Makes the object static or not. What is inside follows, unless it says something else itself. */
  makeStatic(isOn: boolean): void {
    this.setStatic(isOn === (this._parent?.isStatic ?? false) ? null : isOn);
  }

  /** What marks the object in the scene view of the editor. The game does not have it. */
  get sceneIcon(): SceneIcon | null {
    return this._sceneIcon;
  }

  setSceneIcon(icon: SceneIcon | null): void {
    const oldIcon = this._sceneIcon;
    if (sameSceneIcon(oldIcon, icon)) return;
    this._sceneIcon = icon;
    this._scene?.notify({ kind: 'scene-icon-changed', object: this, oldIcon, newIcon: icon });
  }

  /**
   * The color of its row in the Hierarchy, which the objects inside it take on as well. Only that:
   * it never counts as an override of a prefab, and the game does not have it.
   */
  get hierarchyColor(): LookColor | null {
    return this._hierarchyColor;
  }

  setHierarchyColor(color: LookColor | null): void {
    const oldColor = this._hierarchyColor;
    if (oldColor === color) return;
    this._hierarchyColor = color;
    this._scene?.notify({
      kind: 'hierarchy-color-changed',
      object: this,
      oldColor,
      newColor: color,
    });
  }

  /** Set if this object is part of a prefab instance. */
  get prefabLink(): PrefabLink | null {
    return this._prefabLink;
  }

  setPrefabLink(link: PrefabLink | null): void {
    const oldLink = this._prefabLink;
    if (oldLink?.prefab === link?.prefab && oldLink?.object === link?.object) return;
    this._prefabLink = link;
    this._scene?.notify({ kind: 'prefab-link-changed', object: this, oldLink, newLink: link });
  }

  get parent(): GameObject | null {
    return this._parent;
  }

  get children(): readonly GameObject[] {
    return this._children;
  }

  get components(): readonly Component[] {
    return this._components;
  }

  get scene(): Scene | null {
    return this._scene;
  }

  /**
   * Attaches a component.
   * @param index Position in the component list; defaults to the end. The Transform stays first.
   */
  addComponent<T extends Component>(component: T, index?: number): T {
    if (component.gameObject) throw new Error('Component is already attached to a GameObject');
    if (this.hasComponent(component.type)) {
      throw new Error(`GameObject "${this._name}" already has a ${component.type} component`);
    }
    const at =
      index === undefined
        ? this._components.length
        : Math.max(1, Math.min(index, this._components.length));
    component.setOwner(this);
    this._components.splice(at, 0, component);
    this._scene?.notify({ kind: 'component-added', object: this, component, index: at });
    return component;
  }

  removeComponent(component: Component): void {
    const index = this._components.indexOf(component);
    if (index < 0) return;
    if (!this.canRemove(component)) {
      throw new Error(`The ${component.type} component cannot be removed`);
    }
    this._components.splice(index, 1);
    component.setOwner(null);
    this._scene?.notify({ kind: 'component-removed', object: this, component, index });
  }

  canRemove(component: Component): boolean {
    if (component === this.transform) return false;
    return getComponentDefinition(component.type)?.removable ?? true;
  }

  /** Mandatory components stay where they are: the Transform is first and never moves. */
  canMove(component: Component): boolean {
    return this._components.includes(component) && this.canRemove(component);
  }

  /**
   * Moves a component in the list, to be at `index` once it has moved. The index is kept below the
   * Transform and within the list.
   */
  moveComponent(component: Component, index: number): void {
    const oldIndex = this._components.indexOf(component);
    if (oldIndex < 0) return;
    if (!this.canMove(component)) {
      throw new Error(`The ${component.type} component cannot be moved`);
    }
    const newIndex = Math.max(1, Math.min(index, this._components.length - 1));
    if (newIndex === oldIndex) return;
    this._components.splice(oldIndex, 1);
    this._components.splice(newIndex, 0, component);
    this._scene?.notify({ kind: 'component-moved', object: this, component, oldIndex, newIndex });
  }

  /**
   * Where a component goes to be next to another one, as an index for {@link addComponent} or,
   * with `moving`, for {@link moveComponent}. Undefined if the other one is not there.
   * @param moving A component of this object that is taken out of the list first.
   */
  indexNextTo(type: string, place: 'before' | 'after', moving?: Component): number | undefined {
    const anchor = this._components.findIndex((c) => c.type === type);
    if (anchor < 0) return undefined;
    const index = anchor + (place === 'after' ? 1 : 0);
    const from = moving ? this._components.indexOf(moving) : -1;
    return from >= 0 && from < index ? index - 1 : index;
  }

  getComponent<T extends Component>(ctor: abstract new (...args: never[]) => T): T | undefined {
    return this._components.find((c): c is T => c instanceof ctor);
  }

  getComponentByType(type: string): Component | undefined {
    return this._components.find((c) => c.type === type);
  }

  hasComponent(type: string): boolean {
    return this._components.some((c) => c.type === type);
  }

  /** True when `other` is this object or somewhere below it. */
  contains(other: GameObject): boolean {
    for (let node: GameObject | null = other; node; node = node._parent) {
      if (node === this) return true;
    }
    return false;
  }

  /** This object followed by all its descendants, depth first. */
  *walk(): Generator<GameObject> {
    yield this;
    for (const child of this._children) yield* child.walk();
  }

  /** @internal */
  notifyComponentChanged(component: Component, changes: PropertyChange[], source: unknown): void {
    this._scene?.notify({ kind: 'component-changed', object: this, component, changes, source });
  }

  /** @internal Used by Scene to maintain the hierarchy. */
  attachChild(child: GameObject, index: number): void {
    child._parent = this;
    this._children.splice(index, 0, child);
  }

  /** @internal Used by Scene to maintain the hierarchy. */
  detachChild(child: GameObject): void {
    const index = this._children.indexOf(child);
    if (index >= 0) this._children.splice(index, 1);
    child._parent = null;
  }

  /** @internal Used by Scene when the subtree enters or leaves it. */
  setScene(scene: Scene | null): void {
    for (const node of this.walk()) node._scene = scene;
  }
}
