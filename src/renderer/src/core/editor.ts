import { findBuiltinMesh } from '../../../shared/builtin-assets';
import { MeshRendererComponent } from './components/mesh-renderer';
import { Emitter } from './events';
import { GameObject } from './game-object';
import type { Vec3 } from './math';
import { uniqueName } from './naming';
import { Scene } from './scene';
import { deserializeScene, instantiate, sceneToJSON, serializeSubtree } from './serialization';
import { worldPointToLocal } from './world-transform';

export type ToolMode = 'translate' | 'rotate' | 'scale';

export interface DocumentState {
  name: string;
  path: string | null;
  dirty: boolean;
}

export interface EditorEvents {
  'scene-replaced': Scene;
  'selection-changed': GameObject | null;
  'tool-changed': ToolMode;
  'document-changed': DocumentState;
  /** The scene view should move its camera to look at this object. */
  'frame-requested': GameObject;
}

/**
 * Editor state that does not depend on rendering: the open scene, the selection, the active
 * tool and whether there are unsaved changes. UI panels and the viewport observe it.
 */
export class Editor {
  readonly events = new Emitter<EditorEvents>();

  private _scene: Scene;
  private _selection: GameObject | null = null;
  private _tool: ToolMode = 'translate';
  private _path: string | null = null;
  private _dirty = false;
  private unsubscribeScene: () => void;

  constructor(scene = new Scene()) {
    this._scene = scene;
    this.unsubscribeScene = this.watchScene(scene);
  }

  get scene(): Scene {
    return this._scene;
  }
  get selection(): GameObject | null {
    return this._selection;
  }
  get tool(): ToolMode {
    return this._tool;
  }
  get document(): DocumentState {
    return { name: this._scene.name, path: this._path, dirty: this._dirty };
  }

  // --- Documents -------------------------------------------------------------------------

  newScene(): void {
    this.replaceScene(new Scene(), null);
  }

  /** Loads a scene from file contents. Throws SceneFormatError if the file is not valid. */
  openScene(contents: string, path: string | null): void {
    const scene = deserializeScene(contents);
    if (path) scene.name = sceneNameFromPath(path);
    this.replaceScene(scene, path);
  }

  /** Scene file contents for the current scene. */
  serialize(): string {
    return sceneToJSON(this._scene);
  }

  /** Call after the scene was written to `path`. */
  markSaved(path: string): void {
    this._path = path;
    this._scene.name = sceneNameFromPath(path);
    this._dirty = false;
    this.emitDocument();
  }

  // --- Selection and tools ---------------------------------------------------------------

  select(object: GameObject | null): void {
    if (object && object.scene !== this._scene) object = null;
    if (object === this._selection) return;
    this._selection = object;
    this.events.emit('selection-changed', object);
  }

  setTool(tool: ToolMode): void {
    if (tool === this._tool) return;
    this._tool = tool;
    this.events.emit('tool-changed', tool);
  }

  frameSelected(): void {
    if (this._selection) this.events.emit('frame-requested', this._selection);
  }

  // --- Creating and editing objects ------------------------------------------------------

  createEmpty(options: { parent?: GameObject | null; select?: boolean } = {}): GameObject {
    return this.addNew(new GameObject(), options.parent ?? null, undefined, options.select);
  }

  /**
   * Creates a GameObject with a Mesh Renderer for a built-in or project mesh.
   * @param options.worldPosition Where to place it in the scene (defaults to the origin).
   */
  createMesh(
    meshRef: string,
    options: { parent?: GameObject | null; worldPosition?: Vec3; select?: boolean } = {},
  ): GameObject {
    const name = findBuiltinMesh(meshRef)?.name ?? 'Mesh';
    const object = new GameObject(name);
    object.addComponent(new MeshRendererComponent(meshRef));
    const parent = options.parent ?? null;
    if (options.worldPosition) {
      object.transform.setPosition(worldPointToLocal(options.worldPosition, parent));
    }
    return this.addNew(object, parent, undefined, options.select);
  }

  /** Deletes an object and its children, clearing the selection if it was inside. */
  delete(object: GameObject): void {
    if (object.scene !== this._scene) return;
    if (this._selection && object.contains(this._selection)) this.select(null);
    this._scene.remove(object);
  }

  /** Copies an object and its children next to the original and selects the copy. */
  duplicate(object: GameObject): GameObject | null {
    if (object.scene !== this._scene) return null;
    const [copy] = instantiate(serializeSubtree(object), { newIds: true });
    if (!copy) return null;
    const index = this._scene.siblingIndex(object) + 1;
    return this.addNew(copy, object.parent, index, true);
  }

  rename(object: GameObject, name: string): void {
    const trimmed = name.trim();
    if (trimmed) object.setName(trimmed);
  }

  // --- Internals -------------------------------------------------------------------------

  private addNew(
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
    this.select(null);
    this._scene = scene;
    this._path = path;
    this._dirty = false;
    this.unsubscribeScene = this.watchScene(scene);
    this.events.emit('scene-replaced', scene);
    this.emitDocument();
  }

  private watchScene(scene: Scene): () => void {
    return scene.events.on('change', (change) => {
      if (change.kind === 'object-removed' && this._selection && !this._selection.scene) {
        this.select(null);
      }
      if (!this._dirty) {
        this._dirty = true;
        this.emitDocument();
      }
    });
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
