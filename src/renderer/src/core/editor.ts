import { findBuiltinMesh } from '../../../shared/builtin-assets';
import { MADE_BY_SCRIPT } from '../../../shared/live-game';
import { sameSceneIcon, type LookColor, type SceneIcon } from '../../../shared/object-looks';
import { partName } from '../../../shared/models/model-files';
import { normalizeTags } from '../../../shared/tags';
import type { Component, ComponentData } from './component';
import { CameraComponent } from './components/camera';
import { SpriteComponent } from './components/sprite';
import { LightComponent } from './components/light';
import { MeshRendererComponent } from './components/mesh-renderer';
import { PackageComponent } from './components/package';
import { ParticleSystemComponent } from './components/particle-system';
import { getComponentDefinition } from './components/registry';
import { AudioListenerComponent, SoundComponent } from './components/sound';
import { TransformComponent } from './components/transform';
import { Emitter } from './events';
import { GameObject } from './game-object';
import { History } from './history';
import type { Vec3 } from './math';
import { stemOf, uniqueName } from './naming';
import { copyObjects, detach, readScene, writeScene } from './prefabs/instances';
import { describeLinks } from './prefabs/overrides';
import { PrefabError, type Prefab } from './prefabs/prefab';
import { PrefabActions } from './prefabs/prefab-actions';
import { ProjectLibrary } from './project-library';
import { Scene } from './scene';
import { instantiate, serializeSubtree, type GameObjectData } from './serialization';
import {
  clampSnapAmount,
  DEFAULT_SNAP,
  isSnapAmount,
  SNAP_AMOUNTS,
  type SnapSettings,
} from './snapping';
import type { UiPlace } from './ui-anchors';
import { coversWindow, isInOverlay, isOverlayScreen, screenOf } from './ui-screens';
import type { UiSize } from './ui-size';
import { buildUiTemplate, UI_TEMPLATES, type UiNode, type UiTemplate } from './ui-templates';
import { valuesEqual } from './values';
import { worldPointToLocal } from './world-transform';

/** Whether it is the mesh of what a script made in a running game. Only the game has that one. */
function isMadeByScript({ mesh }: Readonly<Record<string, unknown>>): boolean {
  return mesh === MADE_BY_SCRIPT;
}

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

/**
 * A prefab that is open in prefab mode, see {@link Editor.openPrefab}. The editor shows and edits
 * its objects in place of the scene's, with an undo history of their own, until it is left.
 */
export interface PrefabFocus {
  /** Id of the prefab. */
  readonly prefab: string;
  /** The root of the prefab's objects. It stays the only object at the top. */
  readonly root: GameObject;
  /** The instance in the scene it was opened from, or null if it was opened on its own. */
  readonly instance: GameObject | null;
  /** Whether the rest of the scene is shown around it, greyed out. Only with an instance. */
  readonly showsScene: boolean;
  /** True if it has changes that were not saved. */
  readonly dirty: boolean;
  /** Id of the prefab that {@link Editor.closePrefab} goes back to, or null for the scene. */
  readonly previous: string | null;
}

/** A prefab that was open before the current one, and the instance it had been opened from. */
interface PrefabStep {
  prefab: string;
  instance: GameObject | null;
}

/** The scene of the open file and what belongs to it, kept aside while a prefab is open. */
interface ParkedScene {
  scene: Scene;
  selection: GameObject[];
  hiddenIds: Set<string>;
}

interface FocusState {
  prefab: string;
  root: GameObject;
  instance: GameObject | null;
  showsScene: boolean;
  history: History;
  savedMarker: number;
  lastDirty: boolean;
  unsubscribe: () => void;
  /** The way here: the prefabs that were open before this one, the latest last. */
  trail: readonly PrefabStep[];
  /** Whether opening it switched to the UI view, which goes away with it. */
  openedUiView: boolean;
  parked: ParkedScene;
}

/** What was copied last. Kept in memory only. */
export interface Clipboard {
  /** Copied objects, each with its children. */
  objects: GameObjectData[];
  component: ComponentData | null;
}

export interface EditorOptions {
  /** The scripts and assets of the open project. */
  library?: ProjectLibrary;
  /** Shared by editors that can paste what was copied in the other one. */
  clipboard?: Clipboard;
  /** Whether it shows the running game of Play in Editor instead of a scene that is saved. */
  isGame?: boolean;
}

export interface EditorEvents {
  'scene-replaced': Scene;
  /**
   * Prefab mode was entered or left, or another prefab was opened in it, so {@link Editor.scene}
   * and {@link Editor.history} are other ones. Null when the scene is shown again.
   */
  'prefab-mode-changed': PrefabFocus | null;
  /** The open prefab was changed or saved, or the rest of the scene was shown or hidden. */
  'prefab-focus-changed': PrefabFocus;
  /** The selected objects, in the order they were selected; the last one is active. */
  'selection-changed': readonly GameObject[];
  'inspected-changed': Inspected;
  'tool-changed': ToolMode;
  /** The tool of a package was started, which replaces the others, or stopped. */
  'package-tool-changed': string | null;
  'space-changed': TransformSpace;
  'ui-view-changed': boolean;
  /** The UI view shows Overlay Screens for a window of another size. */
  'ui-size-changed': UiSize | null;
  /** Snapping was switched on or off, or how it works changed. */
  'snap-changed': Readonly<SnapSettings>;
  'document-changed': DocumentState;
  /** The scene view should move its camera to look at these objects. */
  'frame-requested': readonly GameObject[];
  'restart-particles': readonly GameObject[];
  /** Objects were hidden in the scene view or shown again, or the scene changed. */
  'visibility-changed': void;
}

/**
 * Editor state that does not depend on rendering: the open scene, its undo history, the
 * selection, the active tool and whether there are unsaved changes. UI panels and the viewport
 * observe it. Every edit made through it is one undo step.
 *
 * In prefab mode, {@link scene}, {@link history} and the selection are those of the open prefab,
 * so every edit goes to the prefab. The scene waits as it was, with its own history.
 */
export class Editor {
  readonly events = new Emitter<EditorEvents>();
  /** Scripts and assets of the open project. */
  readonly library: ProjectLibrary;
  readonly clipboard: Clipboard;
  /**
   * Whether it shows the running game of Play in Editor. Nothing of that is ever saved, and its objects
   * are not connected to prefabs.
   */
  readonly isGame: boolean;
  /** Creating prefabs and editing their instances. */
  readonly prefabs = new PrefabActions(this);
  /**
   * How large a UI Element and what it is in are now, which the scene view sets and tells. Null for one
   * that its anchor does not place, and without a view.
   */
  placeOfUi: (object: GameObject) => UiPlace | null = () => null;

  /** The history of the open scene, also while a prefab is open in prefab mode. */
  private readonly sceneHistory: History;
  private focusState: FocusState | null = null;
  /** Whether a prefab opened from an instance shows the scene around it, as chosen last. */
  private showsSceneAroundPrefab = true;
  /** The scene shown and edited: the open scene, or the scene of the open prefab. */
  private _scene: Scene;
  private _selection: GameObject[] = [];
  private _inspected: Inspected = 'objects';
  private _tool: ToolMode = 'translate';
  private _packageTool: string | null = null;
  private _space: TransformSpace = 'world';
  private _otherSpace: Exclude<TransformSpace, 'world'> = 'local';
  private _snap: Readonly<SnapSettings> = DEFAULT_SNAP;
  private _uiView = false;
  private _uiSize: UiSize | null = null;
  private _path: string | null = null;
  /** Ids of the objects the user hid in the scene view. This is not part of the scene. */
  private hiddenIds = new Set<string>();
  private savedMarker = 0;
  private lastDirty = false;
  private unsubscribeScene: () => void;

  constructor(
    scene = new Scene(),
    {
      library = new ProjectLibrary(),
      clipboard = { objects: [], component: null },
      isGame = false,
    }: EditorOptions = {},
  ) {
    this.library = library;
    this.clipboard = clipboard;
    this.isGame = isGame;
    this._scene = scene;
    this.sceneHistory = this.createHistory();
    this.sceneHistory.attach(scene);
    this.unsubscribeScene = this.watchScene(scene);
  }

  /** The scene that is shown and edited: in prefab mode, the one with the prefab's objects. */
  get scene(): Scene {
    return this._scene;
  }

  /** Undo and redo for {@link scene}. */
  get history(): History {
    return this.focusState?.history ?? this.sceneHistory;
  }

  /** The scene of the open file. It is {@link scene} too, unless a prefab is open. */
  get documentScene(): Scene {
    return this.focusState?.parked.scene ?? this._scene;
  }

  /**
   * @internal The open scene with its history, and the scene of the open prefab with its own.
   * For changes from elsewhere, such as files that moved, which reach both.
   */
  openScenes(): [Scene, History][] {
    const scenes: [Scene, History][] = [[this.documentScene, this.sceneHistory]];
    if (this.focusState) scenes.push([this._scene, this.focusState.history]);
    return scenes;
  }
  get tool(): ToolMode {
    return this._tool;
  }
  get space(): TransformSpace {
    return this._space;
  }
  /**
   * Whether the scene view shows the UI that covers the window in the game, flat and by itself, instead
   * of the scene.
   */
  get uiView(): boolean {
    return this._uiView;
  }
  /**
   * The window that the UI view shows Overlay Screens for. Null for one of the Resolution of each Screen.
   * It is not a part of the scene.
   */
  get uiSize(): Readonly<UiSize> | null {
    return this._uiSize;
  }
  /** Whether gizmo drags snap, and what they snap to. */
  get snap(): Readonly<SnapSettings> {
    return this._snap;
  }
  /** The open scene's file. In prefab mode too: the prefab is described by {@link focus}. */
  get document(): DocumentState {
    return { name: this.documentScene.name, path: this._path, dirty: this.isDirty() };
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

  /**
   * Shows a scene as it was before Easel closed unexpectedly. It counts as changed until it is
   * saved. Throws like {@link openScene}.
   * @param path Its file, which can have something else in it. Null if it was never saved.
   */
  restoreScene(contents: string, path: string | null): void {
    this.openScene(contents, path);
    this.savedMarker = NOT_SAVED;
    this.updateDirty();
  }

  /** Scene file contents for the open scene. In prefab mode too, without the prefab's changes. */
  serialize(): string {
    const scene = this.documentScene;
    const scripts = this.library.schemasFor(scene);
    return writeScene(scene, scripts, this.library.prefabs.find);
  }

  /** Call after the scene was written to `path`. */
  markSaved(path: string): void {
    this.sceneHistory.flush();
    this._path = path;
    this.documentScene.name = sceneNameFromPath(path);
    this.savedMarker = this.sceneHistory.marker;
    this.lastDirty = false;
    this.emitDocument();
  }

  /** @internal For the running game, whose scene has no file that it is named after. */
  setSceneName(name: string): void {
    if (name === this._scene.name) return;
    this._scene.name = name;
    this.emitDocument();
  }

  /** Call after the file of the open scene was moved, or with null after it was deleted. */
  setFile(path: string | null): void {
    this._path = path;
    if (path) this.documentScene.name = sceneNameFromPath(path);
    else this.savedMarker = NOT_SAVED;
    this.lastDirty = this.isDirty();
    this.emitDocument();
  }

  /**
   * Points the components of the open scene, and of the open prefab, to files that were moved, by
   * their old path.
   */
  followFiles(moved: ReadonlyMap<string, string>): void {
    if (moved.size === 0) return;
    for (const [scene, history] of this.openScenes()) {
      history.transact('Move Files', () => {
        const { skybox, lightmap } = scene.settings;
        scene.setSettings({
          lightmap: lightmap && (moved.get(lightmap) ?? lightmap),
          skybox: skybox.map((path) => path && (moved.get(path) ?? path)),
        });
        for (const object of scene.objects()) {
          for (const component of object.components) component.remapReferences(moved);
        }
      });
    }
  }

  /**
   * @internal Changes the open scene in a way that undo leaves alone, such as bringing its prefab
   * instances up to date with a prefab saved in prefab mode. The scene counts as changed then.
   */
  changeSceneUntracked(change: (scene: Scene) => void): void {
    if (!changeUntracked(this.documentScene, this.sceneHistory, change)) return;
    this.savedMarker = NOT_SAVED;
    this.updateDirty();
  }

  /** @internal {@link changeSceneUntracked} for what is shown: the open prefab in prefab mode. */
  changeShownUntracked(change: (scene: Scene) => void): void {
    const focus = this.focusState;
    if (!focus) {
      this.changeSceneUntracked(change);
      return;
    }
    if (!changeUntracked(this._scene, focus.history, change)) return;
    focus.savedMarker = NOT_SAVED;
    this.updateDirty();
  }

  // --- Prefab mode -----------------------------------------------------------------------

  /** The prefab open in prefab mode, or null while the scene is shown. */
  get focus(): PrefabFocus | null {
    const focus = this.focusState;
    if (!focus) return null;
    const { prefab, root, instance, showsScene } = focus;
    const dirty = this.isPrefabDirty(focus);
    const previous = focus.trail[this.previousStep(focus)]?.prefab ?? null;
    return { prefab, root, instance, showsScene, dirty, previous };
  }

  /**
   * Opens a prefab in prefab mode, in place of the prefab that is open, which is left without
   * saving. The prefab's objects, with the values of the prefab itself, take the place of the
   * scene's. Its root is selected. {@link closePrefab} comes back to the prefab that was open.
   * @param instance The instance in the scene it was opened from, to show the scene around it.
   */
  openPrefab(prefab: Prefab, instance: GameObject | null = null): void {
    const open = this.focusState;
    let trail = open?.trail ?? [];
    if (open && open.prefab !== prefab.id) {
      trail = [...trail, { prefab: open.prefab, instance: open.instance }];
    }
    this.showPrefab(prefab, instance, trail);
  }

  /**
   * Opens a prefab in prefab mode as it was before Easel closed unexpectedly. It counts as changed
   * until it is saved.
   * @param contents The objects of the prefab, in the format of a scene file.
   */
  restorePrefab(prefab: Prefab, contents: string, instance: GameObject | null = null): void {
    const scene = readScene(contents, this.library.prefabs.find);
    const roots = [...scene.roots];
    if (roots[0]?.id !== prefab.id) throw new PrefabError(`This is not ${prefab.name}.`);
    for (const root of roots) scene.remove(root);
    this.showPrefab(prefab, instance, [], roots);
    this.focusState!.savedMarker = NOT_SAVED;
    this.updateDirty();
  }

  /**
   * @internal Shows the open prefab with other objects, after its file changed on disk. Its undo
   * history starts again.
   * @param dirty Whether they have changes that are not in the file.
   */
  replaceOpenPrefab(prefab: Prefab, objects: readonly GameObjectData[], dirty: boolean): void {
    const focus = this.focusState;
    if (!focus) return;
    const selected = this._selection.map(({ id }) => id);
    const { showsScene } = focus;
    this.showPrefab(prefab, focus.instance, focus.trail, instantiate(objects));
    this.setShowsScene(showsScene);
    this.setSelection(selected.flatMap((id) => this._scene.findById(id) ?? []));
    if (!dirty) return;
    this.focusState!.savedMarker = NOT_SAVED;
    this.updateDirty();
  }

  private showPrefab(
    prefab: Prefab,
    instance: GameObject | null,
    trail: readonly PrefabStep[],
    objects = instantiate(prefab.objects),
  ): void {
    const open = this.focusState;
    const parked: ParkedScene = open?.parked ?? {
      scene: this._scene,
      selection: this._selection,
      hiddenIds: this.hiddenIds,
    };
    const fromScene = instance?.scene === parked.scene ? instance : null;
    const [root, ...others] = objects;
    if (!root || others.length > 0) throw new PrefabError(`${prefab.name} cannot be opened.`);
    // The root has the prefab's name, which follows its file.
    root.setName(prefab.name);
    const scene = new Scene(prefab.name);
    scene.add(root);

    this.dropFocus();
    const history = this.createHistory();
    const focus: FocusState = {
      prefab: prefab.id,
      root,
      instance: fromScene,
      showsScene: fromScene !== null && this.showsSceneAroundPrefab,
      history,
      savedMarker: 0,
      lastDirty: false,
      unsubscribe: () => undefined,
      trail,
      openedUiView: open?.openedUiView ?? false,
      parked,
    };
    this.focusState = focus;
    history.attach(scene);
    focus.savedMarker = history.marker;
    this._scene = scene;
    this._selection = [];
    this.hiddenIds = new Set();
    focus.unsubscribe = this.watchScene(scene);
    this.events.emit('prefab-mode-changed', this.focus);
    this.setSelection([root]);
    // Another prefab, and not the open one after its file changed.
    if (open?.prefab !== prefab.id) {
      const isUi = coversWindow(root) || (fromScene !== null && coversWindow(fromScene));
      const before = this._uiView && !focus.openedUiView;
      focus.openedUiView = isUi && !before;
      this.setUiView(isUi || before);
    }
  }

  /**
   * Goes back the way the open prefab was entered, without saving: what was changed since the last
   * save is dropped. That opens the prefab that was open before it, as it was saved, or else leaves
   * prefab mode.
   */
  closePrefab(): void {
    const focus = this.focusState;
    if (!focus) return;
    const index = this.previousStep(focus);
    const step = focus.trail[index];
    const prefab = step && this.library.prefabs.find(step.prefab);
    if (prefab) this.showPrefab(prefab, step.instance, focus.trail.slice(0, index));
    else this.leavePrefabMode();
  }

  /**
   * Leaves prefab mode without saving, however many prefabs deep. The scene comes back as it was
   * left, with its selection and its undo history.
   */
  leavePrefabMode(): void {
    const focus = this.focusState;
    if (!focus) return;
    this.dropFocus();
    const { scene, selection, hiddenIds } = focus.parked;
    this._scene = scene;
    this._selection = selection.filter((object) => object.scene === scene);
    this.hiddenIds = hiddenIds;
    this.events.emit('prefab-mode-changed', null);
    this.events.emit('selection-changed', this._selection);
    if (focus.openedUiView) this.setUiView(false);
  }

  /** Where in the trail going back leads, skipping prefabs that were deleted; -1 for the scene. */
  private previousStep(focus: FocusState): number {
    for (let index = focus.trail.length - 1; index >= 0; index--) {
      const { prefab } = focus.trail[index]!;
      if (prefab !== focus.prefab && this.library.prefabs.find(prefab)) return index;
    }
    return -1;
  }

  /** Shows or hides the rest of the scene around a prefab that was opened from an instance. */
  setShowsScene(shows: boolean): void {
    const focus = this.focusState;
    if (!focus?.instance || focus.showsScene === shows) return;
    focus.showsScene = shows;
    this.showsSceneAroundPrefab = shows;
    this.events.emit('prefab-focus-changed', this.focus!);
  }

  /** @internal Call after the open prefab was saved. */
  markPrefabSaved(): void {
    const focus = this.focusState;
    if (!focus) return;
    focus.history.flush();
    focus.savedMarker = focus.history.marker;
    this.updateDirty();
  }

  /** True for the root of the prefab open in prefab mode, which cannot be moved or removed. */
  isPrefabRoot(object: GameObject): boolean {
    return object === this.focusState?.root;
  }

  /**
   * @internal Where an object goes that is put at the top: below the root of the open prefab in
   * prefab mode, because a prefab has a single root.
   */
  parentFor(parent: GameObject | null): GameObject | null {
    return parent ?? this.focusState?.root ?? null;
  }

  // --- The UI view -----------------------------------------------------------------------

  /** Whether the UI view shows an object: Elements of overlays, and those of an open prefab without a Screen. */
  isInUiView(object: GameObject): boolean {
    if (!object.hasComponent('element')) return false;
    return isInOverlay(object) || (this.focusState !== null && screenOf(object) === null);
  }

  /** The Screens that cover the window and are neither turned off nor hidden in the scene view. */
  shownOverlays(): GameObject[] {
    return [...this._scene.objects()].filter(
      (object) =>
        isOverlayScreen(object) && object.enabledInHierarchy && !this.isHiddenInView(object),
    );
  }

  /** Where UI goes that is added to the UI view: the overlay on top of the others, or the open prefab. */
  uiParent(): GameObject | null {
    const priorityOf = (screen: GameObject): number =>
      Number(screen.getComponentByType('screen')?.getProperty('priority'));
    const [first, ...others] = this.shownOverlays();
    if (first) return others.reduce((a, b) => (priorityOf(b) >= priorityOf(a) ? b : a), first);
    const root = this.focusState?.root;
    return root && this.isInUiView(root) ? root : null;
  }

  /**
   * Switches to the UI view if the user is to see these objects and they are only there. A running game has
   * none.
   */
  showInView(objects: readonly GameObject[]): void {
    if (!this.isGame && objects.length > 0 && objects.every(coversWindow)) this.setUiView(true);
  }

  // --- Visibility in the scene view ------------------------------------------------------

  /**
   * Whether the user hid the object with its eye in the Hierarchy. That hides its meshes, and those
   * of its children, in the scene view only: it is not saved in the scene, cannot be undone and
   * leaves the game alone.
   */
  isHidden(object: GameObject): boolean {
    return this.hiddenIdsOf(object).has(object.id);
  }

  /** True if the object or something it is inside was hidden: then the scene view skips it. */
  isHiddenInView(object: GameObject): boolean {
    const ids = this.hiddenIdsOf(object);
    for (let node: GameObject | null = object; node; node = node.parent) {
      if (ids.has(node.id)) return true;
    }
    return false;
  }

  /** What was hidden in the scene of the object: the scene keeps its own in prefab mode. */
  private hiddenIdsOf(object: GameObject): ReadonlySet<string> {
    const parked = this.focusState?.parked;
    return parked && object.scene === parked.scene ? parked.hiddenIds : this.hiddenIds;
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

  /** Forgets the undo and redo steps of the scene and of the open prefab. */
  clearHistory(): void {
    for (const [, history] of this.openScenes()) history.clear();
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

  /** The tool of a package that is active instead of {@link tool}, by its id. Null if none is. */
  get packageTool(): string | null {
    return this._packageTool;
  }

  setPackageTool(id: string | null): void {
    if (id === this._packageTool) return;
    // It works on the scene, which has to be seen for that.
    if (id !== null) this.setUiView(false);
    this._packageTool = id;
    this.events.emit('package-tool-changed', id);
  }

  setTool(tool: ToolMode): void {
    this.setPackageTool(null);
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

  /** Shows the UI that covers the window by itself in the scene view, or the scene again. */
  setUiView(value: boolean): void {
    if (value === this._uiView) return;
    if (value) this.setPackageTool(null);
    this._uiView = value;
    this.events.emit('ui-view-changed', value);
  }

  setUiSize(size: UiSize | null): void {
    if (valuesEqual(size, this._uiSize)) return;
    this._uiSize = size;
    this.events.emit('ui-size-changed', size);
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

  /**
   * Changes snapping. Amounts are kept within their limits; those that are not numbers above 0 are
   * ignored.
   */
  setSnap(changes: Partial<SnapSettings>): void {
    const next: SnapSettings = { ...this._snap };
    if (changes.enabled !== undefined) next.enabled = changes.enabled;
    if (changes.mode !== undefined) next.mode = changes.mode;
    if (changes.base !== undefined) next.base = changes.base;
    for (const amount of SNAP_AMOUNTS) {
      const value = changes[amount];
      if (isSnapAmount(value)) next[amount] = clampSnapAmount(amount, value);
    }
    if (valuesEqual(next, this._snap)) return;
    this._snap = next;
    this.events.emit('snap-changed', next);
  }

  toggleSnap(): void {
    this.setSnap({ enabled: !this._snap.enabled });
  }

  frameSelected(): void {
    this.frame(this._selection);
  }

  /** Has the scene view show these objects as large as they fit, in the UI view if they are only there. */
  frame(objects: readonly GameObject[]): void {
    if (objects.length === 0) return;
    this.showInView(objects);
    this.events.emit('frame-requested', objects);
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
      const parent = this.parentFor(options.parent ?? null);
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

  createParticleSystem(options: CreateOptions = {}): GameObject {
    return this.createWithComponent('Particle System', new ParticleSystemComponent(), options);
  }

  createSprite(asset: string, options: CreateOptions = {}): GameObject {
    const name = asset.slice(asset.lastIndexOf('/') + 1, -'.sprite.json'.length);
    return this.createWithComponent(name, new SpriteComponent({ asset }), options);
  }

  /** Creates a GameObject with a Sound component, which plays audio from named slots. */
  createSound(options: CreateOptions = {}): GameObject {
    return this.createWithComponent('Sound', new SoundComponent(), options);
  }

  /** Creates a GameObject with an Audio Listener component, the ears of the scene. */
  createAudioListener(options: CreateOptions = {}): GameObject {
    return this.createWithComponent('Audio Listener', new AudioListenerComponent(), options);
  }

  /**
   * Creates a ready-made UI object, such as a Button with its label. Everything but a Screen has to be
   * inside of one, so a Screen in the world is made around it when the parent is not in one already.
   * Text uses the first font of the project, if there is one.
   * @param options.inOverlay Put it where the UI view shows it instead when the parent is not in a
   *   Screen: into the overlay on top of the others, or a new one.
   */
  createUi(
    template: UiTemplate,
    options: CreateOptions & { inOverlay?: boolean } = {},
  ): GameObject {
    const label = UI_TEMPLATES.find((t) => t.template === template)?.label ?? template;
    return this.history.transact(`Create ${label}`, () => {
      const { inOverlay = false } = options;
      let parent = this.parentFor(options.parent ?? null);
      // The Element of an open prefab has its Screen where the prefab is used.
      const isInUi = (object: GameObject | null): boolean =>
        object !== null && (screenOf(object) !== null || this.isInUiView(object));
      let outer: GameObject | null = null;
      const isScreen = template === 'screen' || template === 'overlay-screen';
      if (!isScreen && !isInUi(parent) && inOverlay) parent = this.uiParent() ?? parent;
      if (!isScreen && !isInUi(parent)) {
        const screen = buildUiTemplate(inOverlay ? 'overlay-screen' : 'screen', null).object;
        outer = this.addNew(screen, parent, undefined, false);
        parent = outer;
      }
      const font = this.library.files
        .map((file) => file.path)
        .filter((path) => /\.ttf$/i.test(path))
        .sort((a, b) => a.localeCompare(b))[0];
      const tree = buildUiTemplate(template, font ?? null);
      const object = this.addNew(tree.object, parent, undefined, options.select);
      const addChildren = ({ object: node, children }: UiNode): void => {
        for (const child of children) {
          this._scene.add(child.object, node);
          addChildren(child);
        }
      };
      addChildren(tree);
      if (options.worldPosition) {
        const top = outer ?? object;
        top.transform.setPosition(worldPointToLocal(options.worldPosition, top.parent));
      }
      return object;
    });
  }

  private createWithComponent(
    name: string,
    component: Component,
    options: CreateOptions,
  ): GameObject {
    return this.history.transact(`Create ${name}`, () => {
      const object = new GameObject(name);
      object.addComponent(component);
      const parent = this.parentFor(options.parent ?? null);
      if (options.worldPosition) {
        object.transform.setPosition(worldPointToLocal(options.worldPosition, parent));
      }
      return this.addNew(object, parent, undefined, options.select);
    });
  }

  /** Deletes objects and their children. The root of the open prefab stays. */
  delete(objects: readonly GameObject[]): void {
    const targets = objects.filter((o) => o.scene === this._scene && !this.isPrefabRoot(o));
    if (targets.length === 0) return;
    this.history.transact('Delete', () => {
      this.setSelection(this._selection.filter((s) => !targets.some((t) => t.contains(s))));
      for (const object of targets) if (object.scene) this._scene.remove(object);
    });
  }

  deleteSelection(): void {
    this.delete(this.topLevelSelection());
  }

  /**
   * Copies objects (with children) next to the originals and selects the copies. The root of the
   * open prefab has no place for a copy next to it.
   */
  duplicate(objects: readonly GameObject[]): GameObject[] {
    const targets = objects.filter((o) => o.scene === this._scene && !this.isPrefabRoot(o));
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

  /**
   * Puts a new object in the place of each of the objects: below the same parent, at the same place
   * among its siblings, with the same local position, rotation and scale, and switched off if the
   * old one was. The old objects go, with their children, and the new ones are selected. The
   * root of the open prefab stays, and an object inside another one that is replaced goes along
   * with that one.
   * @param create Makes a new object below a parent, which is not selected. It may throw before it
   *   changes anything, such as for a prefab that cannot be put inside itself.
   * @returns The new objects.
   */
  replaceObjects(
    objects: readonly GameObject[],
    create: (parent: GameObject | null) => GameObject,
  ): GameObject[] {
    const candidates = new Set(
      objects.filter((o) => o.scene === this._scene && !this.isPrefabRoot(o)),
    );
    const targets = [...candidates].filter((o) => {
      for (let p = o.parent; p; p = p.parent) if (candidates.has(p)) return false;
      return true;
    });
    if (targets.length === 0) return [];
    return this.history.transact('Replace With', () => {
      const made = targets.map((old) => ({ old, object: create(old.parent) }));
      for (const { old, object } of made) {
        const { parent, transform } = old;
        const { position, rotation, scale } = transform;
        this._scene.setParent(object, parent, {
          index: this._scene.siblingIndex(old),
          keepWorldTransform: false,
        });
        this._scene.remove(old);
        // The name was made unique next to the old object, which is gone now.
        const siblings = (parent ? parent.children : this._scene.roots).filter((s) => s !== object);
        object.setName(
          uniqueName(
            stemOf(object.name),
            siblings.map((s) => s.name),
          ),
        );
        object.transform.set({ position, rotation, scale });
        if (!old.enabled) object.setEnabled(false);
      }
      const replacements = made.map(({ object }) => object);
      this.setSelection(replacements);
      return replacements;
    });
  }

  // --- Copy and paste --------------------------------------------------------------------

  /** True when {@link pasteObjects} has something to paste. */
  get hasCopiedObjects(): boolean {
    return this.clipboard.objects.length > 0;
  }

  /** The type of the copied component, or null if none was copied. */
  get copiedComponentType(): string | null {
    return this.clipboard.component?.type ?? null;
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
    this.clipboard.objects = roots.flatMap((root) => this.saveCopy(root));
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
    if (!this.hasCopiedObjects) return [];
    const target = this.parentFor(parent?.scene === this._scene ? parent : null);
    return this.history.transact('Paste', () => {
      const copies = copyObjects(this.clipboard.objects, this.library.prefabs.find);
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
    const values = component.allProperties();
    if (isMadeByScript(values)) delete values['mesh'];
    this.clipboard.component = values;
  }

  /** True if the copied component can be added to this object as a new component. */
  canPasteComponentAsNew(object: GameObject): boolean {
    const type = this.copiedComponentType;
    return type !== null && type !== TransformComponent.type && !object.hasComponent(type);
  }

  /** Sets `components` to the copied values, where they are of the copied component's type. */
  pasteComponentValues(components: readonly Component[]): void {
    const data = this.clipboard.component;
    if (!data) return;
    const targets = components.filter((c) => c.type === data.type);
    if (targets.length === 0) return;
    const values: Record<string, unknown> = { ...data };
    delete values['type'];
    this.history.transact('Paste Component Values', () => {
      for (const component of targets) {
        // Also what a placeholder has in the place of the values, all at once.
        if (component instanceof PackageComponent) component.replaceValues(values);
        else component.applyValues(values);
      }
    });
  }

  /** Adds a copy of the copied component to the objects that do not have its type yet. */
  pasteComponentAsNew(objects: readonly GameObject[]): void {
    const data = this.clipboard.component;
    const definition = data ? getComponentDefinition(data.type) : undefined;
    if (!data || !definition || data.type === TransformComponent.type) return;
    const targets = objects.filter((o) => o.scene === this._scene && !o.hasComponent(data.type));
    if (targets.length === 0) return;
    this.history.transact('Paste Component As New', () => {
      const values = { ...definition.create().toJSON(), ...data };
      for (const object of targets) object.addComponent(definition.fromJSON(values));
    });
  }

  /** The root of the open prefab keeps the name of the prefab's file. */
  rename(object: GameObject, name: string): void {
    const trimmed = name.trim();
    if (trimmed && trimmed !== object.name && !this.isPrefabRoot(object)) {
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

  /** Marks objects in the scene view with an icon or their name. Null takes the mark away. */
  setSceneIcon(objects: readonly GameObject[], icon: SceneIcon | null): void {
    const targets = objects.filter(
      (o) => o.scene === this._scene && !sameSceneIcon(o.sceneIcon, icon),
    );
    if (targets.length === 0) return;
    this.history.transact(icon ? 'Scene Icon' : 'Remove Scene Icon', () => {
      for (const object of targets) object.setSceneIcon(icon);
    });
  }

  /** Colors the rows of objects in the Hierarchy. With null they look like what they are inside. */
  setHierarchyColor(objects: readonly GameObject[], color: LookColor | null): void {
    const targets = objects.filter((o) => o.scene === this._scene && o.hierarchyColor !== color);
    if (targets.length === 0) return;
    this.history.transact(color ? 'Hierarchy Color' : 'Remove Hierarchy Color', () => {
      for (const object of targets) object.setHierarchyColor(color);
    });
  }

  /**
   * Moves objects under `parent` (null for the root), keeping their world transforms. In prefab
   * mode, the top is below the prefab's root, which itself stays where it is.
   * @param anchor Place them just before or after this sibling instead of at the end.
   */
  reparent(
    objects: readonly GameObject[],
    parent: GameObject | null,
    anchor?: { object: GameObject; place: 'before' | 'after' },
  ): void {
    const target = this.parentFor(parent);
    // Next to the prefab's root is not in the prefab, so they go last below it instead.
    const next = target === parent ? anchor : undefined;
    const movable = objects.filter(
      (o) =>
        o.scene === this._scene &&
        !this.isPrefabRoot(o) &&
        o !== next?.object &&
        !(target && o.contains(target)) &&
        !(next && o.contains(next.object)),
    );
    if (movable.length === 0) return;
    this.history.transact('Reparent', () => {
      let current = next;
      for (const object of movable) {
        // Moved elsewhere, it cannot stay part of its prefab instance, which then lacks it.
        if (object.parent !== target) detach(object, this.library.prefabs.find);
        if (!current) {
          this._scene.setParent(object, target);
          continue;
        }
        const index =
          this._scene.siblingIndex(current.object) + (current.place === 'after' ? 1 : 0);
        this._scene.setParent(object, target, { index });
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

  /**
   * Gives `target` a component of this type, with the values the last of `sources` has. Unless it
   * is a copy, all of `sources` lose theirs. Does nothing if `target` has one already, or for the
   * Transform.
   */
  transferComponent(
    sources: readonly GameObject[],
    target: GameObject,
    type: string,
    { copy = false }: { copy?: boolean } = {},
  ): void {
    const objects = sources.filter((o) => o.scene === this._scene);
    const component = objects.at(-1)?.getComponentByType(type);
    const definition = getComponentDefinition(type);
    if (!component || !definition?.removable) return;
    if (target.scene !== this._scene || target.hasComponent(type)) return;
    this.history.transact(copy ? 'Copy Component' : 'Move Component', () => {
      target.addComponent(definition.fromJSON(component.allProperties()));
      if (copy) return;
      for (const object of objects) {
        const own = object.getComponentByType(type);
        if (own) object.removeComponent(own);
      }
    });
  }

  // --- Internals -------------------------------------------------------------------------

  /** An object with its children, to make copies of. */
  private saveCopy(object: GameObject): GameObjectData[] {
    const copy = serializeSubtree(object, describeLinks(object.walk(), this.library.prefabs.find));
    if (!this.isGame) return copy;
    return copy.map((data) => ({
      ...data,
      components: data.components.filter((component) => !isMadeByScript(component)),
    }));
  }

  /**
   * @internal Puts a new object into the scene, with a name its siblings do not have. At the top,
   * it goes below the root of the open prefab in prefab mode.
   */
  addNew(
    object: GameObject,
    parent: GameObject | null,
    index: number | undefined,
    select = true,
  ): GameObject {
    const target = this.parentFor(parent);
    const siblings = target ? target.children : this._scene.roots;
    object.setName(
      uniqueName(
        object.name,
        siblings.map((s) => s.name),
      ),
    );
    this._scene.add(object, target, target === parent ? index : undefined);
    if (select) this.select(object);
    return object;
  }

  /** A history whose steps remember the selection in the scene it records. */
  private createHistory(): History {
    const history: History = new History({
      get: () =>
        history === this.history ? this._selection : (this.focusState?.parked.selection ?? []),
      set: (objects) => {
        if (history === this.history) this.setSelection(objects);
        else if (this.focusState) this.focusState.parked.selection = [...objects];
      },
    });
    history.events.on('changed', () => this.updateDirty());
    return history;
  }

  /** Forgets the open prefab, leaving what is shown as it is. */
  private dropFocus(): void {
    const focus = this.focusState;
    if (!focus) return;
    focus.unsubscribe();
    focus.history.dispose();
    this.focusState = null;
  }

  private replaceScene(scene: Scene, path: string | null): void {
    // Another scene has no place for the prefab that was opened from this one.
    this.leavePrefabMode();
    this.unsubscribeScene();
    this.setSelection([]);
    // Every scene starts out showing all of its objects, until its remembered view is applied.
    this.hiddenIds = new Set();
    this._scene = scene;
    this._path = path;
    this.sceneHistory.attach(scene);
    this.savedMarker = this.sceneHistory.marker;
    this.lastDirty = false;
    this.unsubscribeScene = this.watchScene(scene);
    this.events.emit('scene-replaced', scene);
    this.emitDocument();
  }

  private watchScene(scene: Scene): () => void {
    return scene.events.on('change', (change) => {
      if (change.kind === 'object-removed') {
        const parked = this.focusState?.parked;
        if (scene === this._scene) {
          const remaining = this._selection.filter((o) => o.scene === scene);
          if (remaining.length !== this._selection.length) this.setSelection(remaining);
        } else if (parked?.scene === scene) {
          parked.selection = parked.selection.filter((o) => o.scene === scene);
        }
      }
      this.updateDirty();
    });
  }

  /** Whether the open scene differs from its file. */
  private isDirty(): boolean {
    if (this.isGame) return false; // it has none
    const history = this.sceneHistory;
    return history.hasPendingSceneChanges || history.marker !== this.savedMarker;
  }

  /** Whether the open prefab differs from its file. */
  private isPrefabDirty(focus: FocusState): boolean {
    const { history } = focus;
    return history.hasPendingSceneChanges || history.marker !== focus.savedMarker;
  }

  private updateDirty(): void {
    const focus = this.focusState;
    if (focus) {
      const isPrefabDirty = this.isPrefabDirty(focus);
      if (isPrefabDirty !== focus.lastDirty) {
        focus.lastDirty = isPrefabDirty;
        this.events.emit('prefab-focus-changed', this.focus!);
      }
    }
    const dirty = this.isDirty();
    if (dirty === this.lastDirty) return;
    this.lastDirty = dirty;
    this.emitDocument();
  }

  private emitDocument(): void {
    this.events.emit('document-changed', this.document);
  }
}

/** Changes a scene without a step to undo. Returns whether anything changed. */
function changeUntracked(scene: Scene, history: History, change: (scene: Scene) => void): boolean {
  let isChanged = false;
  const unsubscribe = scene.events.on('change', () => (isChanged = true));
  try {
    history.untracked(() => change(scene));
  } finally {
    unsubscribe();
  }
  return isChanged;
}

/** `C:\scenes\Level 1.scene.json` → `Level 1`. */
export function sceneNameFromPath(path: string): string {
  const file = path.split(/[\\/]/).pop() ?? path;
  return file.replace(/\.scene\.json$/i, '').replace(/\.json$/i, '') || 'Untitled';
}
