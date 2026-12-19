import { MeshRendererComponent } from '../core/components/mesh-renderer';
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
  droppedPrefab,
  OBJECT_DRAG_TYPE,
  PREFAB_DRAG_TYPE,
} from '../ui/drag-types';
import type { SceneSync } from './scene-sync';

interface ObjectMove {
  type: typeof OBJECT_DRAG_TYPE;
  anchor: GameObject;
  objects: GameObject[];
}

type Placement =
  | { type: typeof ASSET_DRAG_TYPE; mesh: string }
  | { type: typeof PREFAB_DRAG_TYPE; prefab: Prefab }
  | ObjectMove;

function readPlacement(editor: Editor, data: DataTransfer): Placement | null {
  const prefab = droppedPrefab(editor, data);
  if (prefab) return { type: PREFAB_DRAG_TYPE, prefab };
  const mesh = data.getData(ASSET_DRAG_TYPE);
  if (mesh) return { type: ASSET_DRAG_TYPE, mesh };
  const anchor = editor.scene.findById(data.getData(OBJECT_DRAG_TYPE));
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

  show(data: DataTransfer, point: Vec3): boolean {
    const drag = this.drag;
    if (!drag || !data.types.includes(drag.type)) return false;
    data.dropEffect = drag.type === OBJECT_DRAG_TYPE ? 'move' : 'copy';
    this.showing = true;
    if (drag.type === OBJECT_DRAG_TYPE) {
      for (const { object, position } of positions(drag, point)) {
        this.sync.entityFor(object)?.setLocalPosition(...position);
      }
      return true;
    }

    let root = this.preview.roots[0];
    if (!root) {
      if (drag.type === PREFAB_DRAG_TYPE) root = createInstance(drag.prefab);
      else {
        root = new GameObject();
        root.addComponent(new MeshRendererComponent(drag.mesh));
      }
      this.preview.add(root);
    }
    root.transform.setPosition(point);
    return true;
  }

  /** Leaving the view clears the preview but keeps the payload for re-entry. */
  leave(): void {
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

  drop(data: DataTransfer, point: Vec3): boolean {
    const drag = this.drag;
    this.end();
    if (!drag) return false;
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
    } else if (drag.type === PREFAB_DRAG_TYPE) {
      const prefab = droppedPrefab(this.editor, data);
      if (prefab?.id !== drag.prefab.id) return false;
      this.editor.prefabs.instantiate(prefab, { worldPosition: point });
    } else {
      if (data.getData(ASSET_DRAG_TYPE) !== drag.mesh) return false;
      this.editor.createMesh(drag.mesh, { worldPosition: point });
    }
    return true;
  }
}
