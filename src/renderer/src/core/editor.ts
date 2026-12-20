import { findBuiltinMesh } from '../../../shared/builtin-assets';
import { partName } from '../../../shared/models/model-files';
import { normalizeTags } from '../../../shared/tags';
import type { Component, ComponentData } from './component';
import { CameraComponent } from './components/camera';
import { LightComponent } from './components/light';
import { MeshRendererComponent } from './components/mesh-renderer';
import { getComponentDefinition } from './components/registry';
import { AudioListenerComponent, SoundComponent } from './components/sound';
import { TransformComponent } from './components/transform';
import { Emitter } from './events';
import { GameObject } from './game-object';
import { History } from './history';
import type { Vec3 } from './math';
import { uniqueName } from './naming';
import { copyObjects, detach, readScene, writeScene } from './prefabs/instances';
import { describeLinks } from './prefabs/overrides';
import { PrefabActions } from './prefabs/prefab-actions';
import { ProjectLibrary } from './project-library';
import { Scene } from './scene';
import { serializeSubtree, type GameObjectData } from './serialization';
import { clampSnapStep, DEFAULT_SNAP, isStep, SNAP_STEPS, type SnapSettings } from './snapping';
import { valuesEqual } from './values';
import { worldPointToLocal } from './world-transform';

/** Differs from every marker of the history, so the scene counts as changed. */
const NOT_SAVED = -1;

export type ToolMode = 'translate' | 'rotate' | 'scale';

/**
 * How the Move and Rotate gizmos are turned, like Blender's transform orientations: with the
 * world axes (Global), with each object's own axes (Local), with the active object's axes for
 * all objects (Normal), with the scene view's camera (View), or with the active object's parent
 * (Parent).
 */
export type TransformSpace = 'world' | 'local' | 'normal' | 'view' | 'parent';

/** Every gizmo space, in the order of the toolbar's menu. */
export const TRANSFORM_SPACES: readonly TransformSpace[] = [
  'world',
  'local',
  'normal',
  'view',
  'parent',
];

/** Where a created object goes. */
interface CreateOptions {
  parent?: GameObject | null;
  worldPosition?: Vec3;
  select?: boolean;
}

/** What the Inspector shows: the selected objects, or what is selected in the Project panel. */
export type Inspected = 'objects' | 'project';

/** A position in the list of components: just before or after the component of a type. */
export interface ComponentPlace {
  type: string;
  place: 'before' | 'after';
}

export interface DocumentState {
  name: string;
  path: string | null;
  dirty: boolean;
}

export interface EditorEvents {
  'scene-replaced': Scene;
  /** The selected objects, in the order they were selected; the last one is active. */
  'selection-changed': readonly GameObject[];
  'inspected-changed': Inspected;
  'tool-changed': ToolMode;
  'space-changed': TransformSpace;
  /** Snapping was switched on or off, or a step changed. */
  'snap-changed': Readonly<SnapSettings>;
  'document-changed': DocumentState;
  /** The scene view should move its camera to look at these objects. */
  'frame-requested': readonly GameObject[];
  /** Objects were hidden in the scene view or shown again, or the scene changed. */
  'visibility-changed': void;
}

/**
 * Editor state that does not depend on rendering: the open scene, its undo history, the
 * selection, the active tool and whether there are unsaved changes. UI panels and the viewport
 * observe it. Every edit made through it is one undo step.
 */
export class Editor {
  readonly events = new Emitter<EditorEvents>();
  readonly history: History;
  /** Scripts and assets of the open project. */
  readonly library = new ProjectLibrary();
  /** Creating prefabs and editing their instances. */
  readonly prefabs = new PrefabActions(this);

  private _scene: Scene;
  private _selection: GameObject[] = [];
  private _inspected: Inspected = 'objects';
  private _tool: ToolMode = 'translate';
  private _space: TransformSpace = 'world';
  private _otherSpace: Exclude<TransformSpace, 'world'> = 'local';
  private _snap: Readonly<SnapSettings> = DEFAULT_SNAP;
  private _path: string | null = null;
  /** Copied objects (each with its children) and the one copied component. Kept in memory only. */
  private copiedObjects: GameObjectData[] = [];
  private copiedComponent: ComponentData | null = null;
  /** Ids of the objects the user hid in the scene view. This is not part of the scene. */
  private hiddenIds = new Set<string>();
  private savedMarker = 0;
  private lastDirty = false;
  private unsubscribeScene: () => void;

  constructor(scene = new Scene()) {
    this._scene = scene;
    this.history = new History({
      get: () => this._selection,
      set: (objects) => this.setSelection(objects),
    });
    this.history.attach(scene);
    this.history.events.on('changed', () => this.updateDirty());
    this.unsubscribeScene = this.watchScene(scene);
  }

  get scene(): Scene {
    return this._scene;
  }
  get tool(): ToolMode {
    return this._tool;
  }
  get space(): TransformSpace {
    return this._space;
  }
  /** Whether gizmo drags snap, and the steps they snap to. */
  get snap(): Readonly<SnapSettings> {
    return this._snap;
  }
  get document(): DocumentState {
    return { name: this._scene.name, path: this._path, dirty: this.isDirty() };
  }

  // --- Documents -------------------------------------------------------------------------

  newScene(): void {
    this.replaceScene(new Scene(), null);
  }

  /** Loads a scene from file contents. Throws SceneFormatError if the file is not valid. */
  openScene(contents: string, path: string | null): void {
    const scene = readScene(contents, this.library.prefabs.find);
    if (path) scene.name = sceneNameFromPath(path);
    this.replaceScene(scene, path);
  }

  /** Scene file contents for the current scene. */
  serialize(): string {
    const scripts = this.library.schemasFor(this._scene);
    return writeScene(this._scene, scripts, this.library.prefabs.find);
  }

  /** Call after the scene was written to `path`. */
  markSaved(path: string): void {
    this.history.flush();
    this._path = path;
    this._scene.name = sceneNameFromPath(path);
    this.savedMarker = this.history.marker;
    this.lastDirty = false;
    this.emitDocument();
  }

  /** Call after the file of the open scene was moved, or with null after it was deleted. */
  setFile(path: string | null): void {
    this._path = path;
    if (path) this._scene.name = sceneNameFromPath(path);
    else this.savedMarker = NOT_SAVED;
    this.lastDirty = this.isDirty();
    this.emitDocument();
  }

  /** Points the components of the open scene to files that were moved, by their old path. */
  followFiles(moved: ReadonlyMap<string, string>): void {
    if (moved.size === 0) return;
    this.history.transact('Move Files', () => {
      const { skybox, lightmap } = this._scene.settings;
      this._scene.setSettings({
        lightmap: lightmap && (moved.get(lightmap) ?? lightmap),
        skybox: skybox.map((path) => path && (moved.get(path) ?? path)),
      });
      for (const object of this._scene.objects()) {
        for (const component of object.components) component.remapReferences(moved);
      }
    });
  }

  // --- Visibility in the scene view ------------------------------------------------------

  /**
   * Whether the user hid the object with its eye in the Hierarchy. That hides its meshes, and those
   * of its children, in the scene view only: it is not saved in the scene, cannot be undone and
   * leaves the game alone.
   */
  isHidden(object: GameObject): boolean {
    return this.hiddenIds.has(object.id);
  }

  /** True if the object or something it is inside was hidden: then the scene view skips it. */
  isHiddenInView(object: GameObject): boolean {
    for (let node: GameObject | null = object; node; node = node.parent) {
      if (this.hiddenIds.has(node.id)) return true;
    }
    return false;
  }

  setHidden(objects: readonly GameObject[], hidden: boolean): void {
    let isChanged = false;
    for (const object of objects) {
      if (object.scene !== this._scene || this.hiddenIds.has(object.id) === hidden) continue;
      if (hidden) this.hiddenIds.add(object.id);
      else this.hiddenIds.delete(object.id);
      isChanged = true;
    }
    if (isChanged) this.events.emit('visibility-changed', undefined);
  }

  /** The ids of the hidden objects of the open scene, which is what is remembered for it. */
  get hiddenObjects(): string[] {
    return [...this.hiddenIds].filter((id) => this._scene.findById(id));
  }

  /** Hides these objects of the open scene, and shows all others. */
  setHiddenObjects(ids: readonly string[]): void {
    this.hiddenIds = new Set(ids);
    this.events.emit('visibility-changed', undefined);
  }

  // --- Undo ------------------------------------------------------------------------------

  undo(): void {
    this.history.undo();
  }

  redo(): void {
    this.history.redo();
  }

  // --- Selection -------------------------------------------------------------------------

  /** Selected objects in selection order. */
  get selection(): readonly GameObject[] {
    return this._selection;
  }

  /** The most recently selected object: first in the Inspector, used for local gizmo space. */
  get activeObject(): GameObject | null {
    return this._selection.at(-1) ?? null;
  }

  isSelected(object: GameObject): boolean {
    return this._selection.includes(object);
  }

  /** Selects only `object`, or nothing. */
  select(object: GameObject | null): void {
    this.setSelection(object ? [object] : []);
  }

  setSelection(objects: readonly GameObject[]): void {
    const next = [...new Set(objects)].filter((o) => o.scene === this._scene);
    const current = this._selection;
    const isSame = next.length === current.length && next.every((o, i) => o === current[i]);
    if (!isSame) this._selection = next;
    // Also for the same objects: clicking them is how you get back to them.
    this.inspect('objects');
    if (!isSame) this.events.emit('selection-changed', this._selection);
  }

  get inspected(): Inspected {
    return this._inspected;
  }

  /** Shows the most recent selection. An active Project selection clears the scene selection. */
  inspect(inspected: Inspected): void {
    if (inspected === this._inspected) return;
    const clearObjects = inspected === 'project' && this._selection.length > 0;
    if (clearObjects) this._selection = [];
    this._inspected = inspected;
    this.events.emit('inspected-changed', inspected);
    if (clearObjects) this.events.emit('selection-changed', this._selection);
  }

  /** Adds an object to the selection, or removes it if already selected (Ctrl+click). */
  toggleSelected(object: GameObject): void {
    this.setSelection(
      this.isSelected(object)
        ? this._selection.filter((o) => o !== object)
        : [...this._selection, object],
    );
  }

  addToSelection(objects: readonly GameObject[]): void {
    this.setSelection([...this._selection.filter((o) => !objects.includes(o)), ...objects]);
  }

  /** Selects every object in the scene. */
  selectAll(): void {
    this.setSelection([...this._scene.objects()]);
  }

  /** Selected objects that do not have a selected ancestor, in hierarchy order. */
  topLevelSelection(): GameObject[] {
    const selected = new Set(this._selection);
    return [...this._scene.objects()].filter((o) => {
      if (!selected.has(o)) return false;
      for (let p = o.parent; p; p = p.parent) if (selected.has(p)) return false;
      return true;
    });
  }

  setTool(tool: ToolMode): void {
    if (tool === this._tool) return;
    this._tool = tool;
    this.events.emit('tool-changed', tool);
  }

  setSpace(space: TransformSpace): void {
    if (space === this._space) return;
    this._space = space;
    if (space !== 'world') this._otherSpace = space;
    this.events.emit('space-changed', space);
  }

  /**
   * The space other than Global that was chosen last, at first Local. {@link toggleSpace} goes
   * there from Global.
   */
  get otherSpace(): Exclude<TransformSpace, 'world'> {
    return this._otherSpace;
  }

  /** Switches between Global and {@link otherSpace}. */
  toggleSpace(): void {
    this.setSpace(this._space === 'world' ? this._otherSpace : 'world');
  }

  /** Changes snapping. Steps are kept within their limits; steps that are not numbers are ignored. */
  setSnap(changes: Partial<SnapSettings>): void {
    const next: SnapSettings = { ...this._snap };
    if (changes.enabled !== undefined) next.enabled = changes.enabled;
    for (const step of SNAP_STEPS) {
      const value = changes[step];
      if (isStep(value)) next[step] = clampSnapStep(step, value);
    }
    if (valuesEqual(next, this._snap)) return;
    this._snap = next;
    this.events.emit('snap-changed', next);
  }

  toggleSnap(): void {
    this.setSnap({ enabled: !this._snap.enabled });
  }

  frameSelected(): void {
    if (this._selection.length > 0) this.events.emit('frame-requested', this._selection);
  }

  // --- Creating and editing objects (each call is one undo step) -------------------------

  createEmpty(options: { parent?: GameObject | null; select?: boolean } = {}): GameObject {
    return this.history.transact('Create Empty', () =>
      this.addNew(new GameObject(), options.parent ?? null, undefined, options.select),
    );
  }

  /**
   * Creates a GameObject with a Mesh Renderer for a built-in or project mesh.
   * @param options.worldPosition Where to place it in the scene (defaults to the origin).
   */
  createMesh(
    meshRef: string,
    options: { parent?: GameObject | null; worldPosition?: Vec3; select?: boolean } = {},
  ): GameObject {
    const name = findBuiltinMesh(meshRef)?.name ?? partName(meshRef);
    return this.history.transact(`Create ${name}`, () => {
      const object = new GameObject(name);
      object.addComponent(new MeshRendererComponent(meshRef));
      const parent = options.parent ?? null;
      if (options.worldPosition) {
        object.transform.setPosition(worldPointToLocal(options.worldPosition, parent));
      }
      return this.addNew(object, parent, undefined, options.select);
    });
  }

  /** Creates a GameObject with a Camera component. */
  createCamera(options: CreateOptions = {}): GameObject {
    return this.createWithComponent('Camera', new CameraComponent(), options);
  }

  /** Creates a GameObject with a Light component of the given type. */
  createLight(
    lightType: 'directional' | 'point' | 'spot',
    options: CreateOptions = {},
  ): GameObject {
    const name = { directional: 'Directional Light', point: 'Point Light', spot: 'Spot Light' }[
      lightType
    ];
    return this.createWithComponent(name, new LightComponent({ lightType }), options);
  }

  /** Creates a GameObject with a Sound component, which plays audio from named slots. */
  createSound(options: CreateOptions = {}): GameObject {
    return this.createWithComponent('Sound', new SoundComponent(), options);
  }

  /** Creates a GameObject with an Audio Listener component, the ears of the scene. */
  createAudioListener(options: CreateOptions = {}): GameObject {
    return this.createWithComponent('Audio Listener', new AudioListenerComponent(), options);
  }

  private createWithComponent(
    name: string,
    component: Component,
    options: CreateOptions,
  ): GameObject {
    return this.history.transact(`Create ${name}`, () => {
      const object = new GameObject(name);
      object.addComponent(component);
      const parent = options.parent ?? null;
      if (options.worldPosition) {
        object.transform.setPosition(worldPointToLocal(options.worldPosition, parent));
      }
      return this.addNew(object, parent, undefined, options.select);
    });
  }

  /** Deletes objects and their children. */
  delete(objects: readonly GameObject[]): void {
    const targets = objects.filter((o) => o.scene === this._scene);
    if (targets.length === 0) return;
    this.history.transact('Delete', () => {
      this.setSelection(this._selection.filter((s) => !targets.some((t) => t.contains(s))));
      for (const object of targets) if (object.scene) this._scene.remove(object);
    });
  }

  deleteSelection(): void {
    this.delete(this.topLevelSelection());
  }

  /** Copies objects (with children) next to the originals and selects the copies. */
  duplicate(objects: readonly GameObject[]): GameObject[] {
    const targets = objects.filter((o) => o.scene === this._scene);
    if (targets.length === 0) return [];
    return this.history.transact('Duplicate', () => {
      const copies = targets.flatMap((object) => {
        const [copy] = copyObjects(this.saveCopy(object), this.library.prefabs.find);
        if (!copy) return [];
        const index = this._scene.siblingIndex(object) + 1;
        return [this.addNew(copy, object.parent, index, false)];
      });
      this.setSelection(copies);
      return copies;
    });
  }

  duplicateSelection(): GameObject[] {
    return this.duplicate(this.topLevelSelection());
  }

  // --- Copy and paste --------------------------------------------------------------------

  /** True when {@link pasteObjects} has something to paste. */
  get hasCopiedObjects(): boolean {
    return this.copiedObjects.length > 0;
  }

  /** The type of the copied component, or null if none was copied. */
  get copiedComponentType(): string | null {
    return this.copiedComponent?.type ?? null;
  }

  /**
   * Remembers objects with all their children and components. An object whose ancestor is also
   * in the list is left out, since it comes along with the ancestor.
   */
  copyObjects(objects: readonly GameObject[]): void {
    const targets = new Set(objects.filter((o) => o.scene === this._scene));
    const roots = [...this._scene.objects()].filter((o) => {
      if (!targets.has(o)) return false;
      for (let p = o.parent; p; p = p.parent) if (targets.has(p)) return false;
      return true;
    });
    if (roots.length === 0) return;
    this.copiedObjects = roots.flatMap((root) => this.saveCopy(root));
  }

  copySelection(): void {
    this.copyObjects(this._selection);
  }

  /** Copies the selected objects, then deletes them. */
  cutSelection(): void {
    this.history.transact('Cut', () => {
      this.copySelection();
      this.deleteSelection();
    });
  }

  /**
   * Adds copies of the copied objects with fresh ids and selects them. Attributes that refer to
   * another copied object point to its copy; the others keep pointing to the original.
   * @param parent Where to put them; null for the scene root.
   * @param after Place them right after this sibling instead of at the end.
   */
  pasteObjects(parent: GameObject | null, after?: GameObject): GameObject[] {
    if (this.copiedObjects.length === 0) return [];
    const target = parent?.scene === this._scene ? parent : null;
    return this.history.transact('Paste', () => {
      const copies = copyObjects(this.copiedObjects, this.library.prefabs.find);
      let index =
        after && after.scene === this._scene && after.parent === target
          ? this._scene.siblingIndex(after) + 1
          : undefined;
      const added = copies.map((copy) => {
        const placed = this.addNew(copy, target, index, false);
        if (index !== undefined) index += 1;
        return placed;
      });
      this.setSelection(added);
      return added;
    });
  }

  /** Pastes next to the active object, so a copy ends up beside the original. */
  pasteSelection(): GameObject[] {
    const active = this.activeObject;
    return active ? this.pasteObjects(active.parent, active) : this.pasteObjects(null);
  }

  /** Remembers a component's values, to paste onto other objects. */
  copyComponent(component: Component): void {
    this.copiedComponent = component.allProperties();
  }

  /** True if the copied component can be added to this object as a new component. */
  canPasteComponentAsNew(object: GameObject): boolean {
    const type = this.copiedComponentType;
    return type !== null && type !== TransformComponent.type && !object.hasComponent(type);
  }

  /** Sets `components` to the copied values, where they are of the copied component's type. */
  pasteComponentValues(components: readonly Component[]): void {
    const data = this.copiedComponent;
    if (!data) return;
    const targets = components.filter((c) => c.type === data.type);
    if (targets.length === 0) return;
    const values: Record<string, unknown> = { ...data };
    delete values['type'];
    this.history.transact('Paste Component Values', () => {
      for (const component of targets) component.applyValues(values);
    });
  }

  /** Adds a copy of the copied component to the objects that do not have its type yet. */
  pasteComponentAsNew(objects: readonly GameObject[]): void {
    const data = this.copiedComponent;
    const definition = data ? getComponentDefinition(data.type) : undefined;
    if (!data || !definition || data.type === TransformComponent.type) return;
    const targets = objects.filter((o) => o.scene === this._scene && !o.hasComponent(data.type));
    if (targets.length === 0) return;
    this.history.transact('Paste Component As New', () => {
      for (const object of targets) object.addComponent(definition.fromJSON(data));
    });
  }

  rename(object: GameObject, name: string): void {
    const trimmed = name.trim();
    if (trimmed && trimmed !== object.name) {
      this.history.transact('Rename', () => object.setName(trimmed));
    }
  }

  /** Switches objects on or off. Their children go with them, but keep their own setting. */
  setEnabled(objects: readonly GameObject[], enabled: boolean): void {
    const targets = objects.filter((o) => o.scene === this._scene && o.enabled !== enabled);
    if (targets.length === 0) return;
    this.history.transact(enabled ? 'Enable' : 'Disable', () => {
      for (const object of targets) object.setEnabled(enabled);
    });
  }

  /** Gives objects tags, which they do not have yet. Several can be given, separated by commas. */
  addTags(objects: readonly GameObject[], tags: readonly string[]): void {
    const added = normalizeTags(tags);
    const targets = objects.filter((o) => o.scene === this._scene);
    if (added.length === 0 || targets.length === 0) return;
    this.history.transact('Add Tag', () => {
      for (const object of targets) object.setTags([...object.tags, ...added]);
    });
  }

  removeTag(objects: readonly GameObject[], tag: string): void {
    const targets = objects.filter((o) => o.scene === this._scene && o.hasTag(tag));
    if (targets.length === 0) return;
    this.history.transact('Remove Tag', () => {
      for (const object of targets) object.setTags(object.tags.filter((t) => t !== tag));
    });
  }

  /**
   * Moves objects under `parent` (null for the root), keeping their world transforms.
   * @param anchor Place them just before or after this sibling instead of at the end.
   */
  reparent(
    objects: readonly GameObject[],
    parent: GameObject | null,
    anchor?: { object: GameObject; place: 'before' | 'after' },
  ): void {
    const movable = objects.filter(
      (o) =>
        o.scene === this._scene &&
        o !== anchor?.object &&
        !(parent && o.contains(parent)) &&
        !(anchor && o.contains(anchor.object)),
    );
    if (movable.length === 0) return;
    this.history.transact('Reparent', () => {
      let current = anchor;
      for (const object of movable) {
        // Moved elsewhere, it cannot stay part of its prefab instance, which then lacks it.
        if (object.parent !== parent) detach(object, this.library.prefabs.find);
        if (!current) {
          this._scene.setParent(object, parent);
          continue;
        }
        const index =
          this._scene.siblingIndex(current.object) + (current.place === 'after' ? 1 : 0);
        this._scene.setParent(object, parent, { index });
        // Keep the moved objects in order: each following one goes after the previous.
        if (current.place === 'after') current = { object, place: 'after' };
      }
    });
  }

  addComponent(object: GameObject, component: Component): void {
    this.history.transact('Add Component', () => object.addComponent(component));
  }

  /**
   * Adds a script of the project to every object that does not have it yet.
   * @param place Where to put it, next to a component of that type. It goes last on objects that
   * do not have one.
   */
  addScript(objects: readonly GameObject[], name: string, place?: ComponentPlace): void {
    this.history.transact('Add Component', () => {
      for (const object of objects) {
        const script = this.library.createScript(name);
        if (object.hasComponent(script.type)) continue;
        object.addComponent(script, place && object.indexNextTo(place.type, place.place));
      }
    });
  }

  /**
   * Moves the components of a type, of the objects that have it, next to the components of another
   * type. The Transform cannot be moved, and stays first.
   */
  moveComponent(objects: readonly GameObject[], type: string, to: ComponentPlace): void {
    if (type === to.type) return;
    this.history.transact('Move Component', () => {
      for (const object of objects) {
        const component = object.getComponentByType(type);
        const index = object.indexNextTo(to.type, to.place, component);
        if (component && index !== undefined && object.canMove(component)) {
          object.moveComponent(component, index);
        }
      }
    });
  }

  removeComponent(object: GameObject, component: Component): void {
    this.history.transact('Remove Component', () => object.removeComponent(component));
  }

  // --- Internals -------------------------------------------------------------------------

  /** An object with its children, to make copies of. */
  private saveCopy(object: GameObject): GameObjectData[] {
    return serializeSubtree(object, describeLinks(object.walk(), this.library.prefabs.find));
  }

  /** @internal Puts a new object into the scene, with a name its siblings do not have. */
  addNew(
    object: GameObject,
    parent: GameObject | null,
    index: number | undefined,
    select = true,
  ): GameObject {
    const siblings = parent ? parent.children : this._scene.roots;
    object.setName(
      uniqueName(
        object.name,
        siblings.map((s) => s.name),
      ),
    );
    this._scene.add(object, parent, index);
    if (select) this.select(object);
    return object;
  }

  private replaceScene(scene: Scene, path: string | null): void {
    this.unsubscribeScene();
    this.setSelection([]);
    // Every scene starts out showing all of its objects, until its remembered view is applied.
    this.hiddenIds = new Set();
    this._scene = scene;
    this._path = path;
    this.history.attach(scene);
    this.savedMarker = this.history.marker;
    this.lastDirty = false;
    this.unsubscribeScene = this.watchScene(scene);
    this.events.emit('scene-replaced', scene);
    this.emitDocument();
  }

  private watchScene(scene: Scene): () => void {
    return scene.events.on('change', (change) => {
      if (change.kind === 'object-removed') {
        const remaining = this._selection.filter((o) => o.scene === scene);
        if (remaining.length !== this._selection.length) this.setSelection(remaining);
      }
      this.updateDirty();
    });
  }

  private isDirty(): boolean {
    return this.history.hasPendingSceneChanges || this.history.marker !== this.savedMarker;
  }

  private updateDirty(): void {
    const dirty = this.isDirty();
    if (dirty === this.lastDirty) return;
    this.lastDirty = dirty;
    this.emitDocument();
  }

  private emitDocument(): void {
    this.events.emit('document-changed', this.document);
  }
}

/** `C:\scenes\Level 1.scene.json` → `Level 1`. */
export function sceneNameFromPath(path: string): string {
  const file = path.split(/[\\/]/).pop() ?? path;
  return file.replace(/\.scene\.json$/i, '').replace(/\.json$/i, '') || 'Untitled';
}
