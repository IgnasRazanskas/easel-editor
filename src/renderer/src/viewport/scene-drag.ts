import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { SpriteComponent } from '../core/components/sprite';
import type { Editor } from '../core/editor';
import { GameObject } from '../core/game-object';
import type { Vec3 } from '../core/math';
import { createInstance } from '../core/prefabs/instances';
import type { Prefab } from '../core/prefabs/prefab';
import { Scene } from '../core/scene';
import { worldPointToLocal, worldPosition } from '../core/world-transform';
import {
  ASSET_DRAG_TYPE,
  draggedObjects,
  droppedObject,
  droppedPrefab,
  MATERIAL_DRAG_TYPE,
  OBJECT_DRAG_TYPE,
  PREFAB_DRAG_TYPE,
  SPRITE_DRAG_TYPE,
} from '../ui/drag-types';
import { tryPrefab } from '../ui/prefab-menus';
import type { MaterialSlot, SceneSync } from './scene-sync';

interface ObjectMove {
  type: typeof OBJECT_DRAG_TYPE;
  anchor: GameObject;
  objects: GameObject[];
}

type AssetPlacement =
  | { type: typeof SPRITE_DRAG_TYPE; path: string }
  | { type: typeof ASSET_DRAG_TYPE; mesh: string }
  | { type: typeof PREFAB_DRAG_TYPE; prefab: Prefab };

type Placement = { type: typeof MATERIAL_DRAG_TYPE; path: string } | AssetPlacement | ObjectMove;
export type DragTarget = Vec3 | MaterialSlot | null;

function readPlacement(editor: Editor, data: DataTransfer): Placement | null {
  const path = data.getData(MATERIAL_DRAG_TYPE);
  if (path && editor.library.materials.get(path)) return { type: MATERIAL_DRAG_TYPE, path };
  const prefab = droppedPrefab(editor, data);
  if (prefab) return { type: PREFAB_DRAG_TYPE, prefab };
  const sprite = data.getData(SPRITE_DRAG_TYPE);
  if (sprite && editor.library.sprites.get(sprite)) return { type: SPRITE_DRAG_TYPE, path: sprite };
  const mesh = data.getData(ASSET_DRAG_TYPE);
  if (mesh) return { type: ASSET_DRAG_TYPE, mesh };
  const anchor = droppedObject(editor, data);
  return anchor
    ? { type: OBJECT_DRAG_TYPE, anchor, objects: draggedObjects(editor, anchor) }
    : null;
}

/** Place the grabbed row at the cursor, translating the selected roots together in world space. */
function positions(drag: ObjectMove, point: Vec3) {
  const [x, y, z] = worldPosition(drag.anchor);
  return drag.objects.map((object) => {
    const [ox, oy, oz] = worldPosition(object);
    const target: Vec3 = [point[0] + (ox - x), point[1] + (oy - y), point[2] + (oz - z)];
    return { object, position: worldPointToLocal(target, object.parent) };
  });
}

/** Project assets have their own temporary scene. Hierarchy moves affect only the view until drop. */
export class SceneDrag {
  private readonly preview = new Scene();
  private drag: Placement | null = null;
  private showing = false;

  constructor(
    private readonly editor: Editor,
    private readonly sync: SceneSync,
    previewSync: SceneSync,
  ) {
    previewSync.setScene(this.preview);
  }

  /** Read the data after the source panel filled it in. During dragover only types are readable. */
  start(data: DataTransfer | null): void {
    this.end();
    this.drag = data && readPlacement(this.editor, data);
  }

  get isMaterial(): boolean {
    return this.drag?.type === MATERIAL_DRAG_TYPE;
  }

  get showsPivot(): boolean {
    return this.drag?.type === ASSET_DRAG_TYPE || this.drag?.type === SPRITE_DRAG_TYPE;
  }

  get isPrefab(): boolean {
    return this.prefab !== null;
  }

  /** The prefab that is dragged. */
  get prefab(): Prefab | null {
    return this.drag?.type === PREFAB_DRAG_TYPE ? this.drag.prefab : null;
  }

  show(data: DataTransfer, target: DragTarget): boolean {
    const drag = this.drag;
    if (!drag || !data.types.includes(drag.type)) return false;
    if (drag.type === MATERIAL_DRAG_TYPE) {
      const preview =
        target && !Array.isArray(target) && this.editor.library.materials.get(drag.path)
          ? { ...target, path: drag.path }
          : null;
      this.sync.previewMaterial(preview);
      data.dropEffect = preview ? 'copy' : 'none';
      return preview !== null;
    }
    if (!Array.isArray(target)) return false;
    data.dropEffect = drag.type === OBJECT_DRAG_TYPE ? 'move' : 'copy';
    if (drag.type === OBJECT_DRAG_TYPE) {
      this.showing = true;
      for (const { object, position } of positions(drag, target)) {
        this.sync.entityFor(object)?.setLocalPosition(...position);
      }
    } else {
      this.showAsset(drag, target);
    }
    return true;
  }

  private showAsset(drag: AssetPlacement, point: Vec3): void {
    this.showing = true;
    let root = this.preview.roots[0];
    if (!root) {
      if (drag.type === PREFAB_DRAG_TYPE) root = createInstance(drag.prefab);
      else {
        root = new GameObject();
        if (drag.type === SPRITE_DRAG_TYPE)
          root.addComponent(new SpriteComponent({ asset: drag.path }));
        else root.addComponent(new MeshRendererComponent(drag.mesh));
      }
      this.preview.add(root);
    }
    root.transform.setPosition(point);
  }

  /** Leaving the view clears the preview but keeps the payload for re-entry. */
  leave(): void {
    if (this.isMaterial) this.sync.previewMaterial(null);
    if (!this.showing) return;
    this.showing = false;
    if (this.drag?.type === OBJECT_DRAG_TYPE) {
      for (const object of this.drag.objects) {
        this.sync.entityFor(object)?.setLocalPosition(...object.transform.position);
      }
    }
    const root = this.preview.roots[0];
    if (root) this.preview.remove(root);
  }

  end(): void {
    this.leave();
    this.drag = null;
  }

  drop(data: DataTransfer, target: DragTarget): boolean {
    const drag = this.drag;
    this.end();
    if (!drag) return false;
    if (drag.type === MATERIAL_DRAG_TYPE) {
      if (
        !target ||
        Array.isArray(target) ||
        data.getData(drag.type) !== drag.path ||
        !this.editor.library.materials.get(drag.path)
      )
        return false;
      const { mesh, slot } = target;
      if (mesh.gameObject?.scene !== this.editor.scene) return false;
      const label = this.editor.library.findMesh(mesh.mesh)?.slots[slot] ?? 'Material';
      this.editor.history.transact(`Edit ${label}`, () => mesh.setMaterial(slot, drag.path));
      return true;
    }
    if (!Array.isArray(target)) return false;
    const point = target;
    if (drag.type === OBJECT_DRAG_TYPE) {
      if (
        data.getData(OBJECT_DRAG_TYPE) !== drag.anchor.id ||
        drag.anchor.scene !== this.editor.scene
      )
        return false;
      if (drag.objects.some((object) => object.scene !== this.editor.scene)) return false;
      this.editor.history.transact('Move', () => {
        for (const { object, position } of positions(drag, point)) {
          object.transform.setPosition(position);
        }
        this.editor.setSelection(drag.objects);
      });
    } else if (drag.type === SPRITE_DRAG_TYPE) {
      if (data.getData(drag.type) !== drag.path || !this.editor.library.sprites.get(drag.path))
        return false;
      this.editor.createSprite(drag.path, { worldPosition: point });
    } else if (drag.type === PREFAB_DRAG_TYPE) {
      const prefab = droppedPrefab(this.editor, data);
      if (prefab?.id !== drag.prefab.id) return false;
      // In prefab mode, a prefab cannot go inside itself.
      tryPrefab(() =>
        this.editor.showInView([this.editor.prefabs.instantiate(prefab, { worldPosition: point })]),
      );
    } else {
      if (data.getData(ASSET_DRAG_TYPE) !== drag.mesh) return false;
      this.editor.createMesh(drag.mesh, { worldPosition: point });
    }
    return true;
  }
}
