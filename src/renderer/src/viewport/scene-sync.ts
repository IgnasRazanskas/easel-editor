import { Entity, type GraphNode } from 'playcanvas';
import { findBuiltinMesh } from '../../../shared/builtin-assets';
import { CameraComponent } from '../core/components/camera';
import { MeshRendererComponent } from '../core/components/mesh-renderer';
import { TransformComponent } from '../core/components/transform';
import type { GameObject } from '../core/game-object';
import type { Scene, SceneChange } from '../core/scene';

/**
 * Mirrors a core {@link Scene} as PlayCanvas entities under `root`, and keeps them in step as
 * the scene changes. The core scene is the source of truth; entities are only a view of it.
 */
export class SceneSync {
  private readonly entities = new Map<GameObject, Entity>();
  private readonly objects = new Map<GraphNode, GameObject>();
  private scene: Scene | null = null;
  private unsubscribe: (() => void) | null = null;

  /**
   * @param root Entity the scene is built under.
   * @param ignoreSource Transform changes made with this source are not applied back, because
   *   they came from the entity (the gizmo moved it).
   */
  constructor(
    private readonly root: Entity,
    private readonly ignoreSource: unknown,
  ) {}

  setScene(scene: Scene): void {
    this.unsubscribe?.();
    for (const child of [...this.root.children]) (child as Entity).destroy();
    this.entities.clear();
    this.objects.clear();

    this.scene = scene;
    for (const object of scene.roots) this.build(object, this.root);
    this.unsubscribe = scene.events.on('change', (change) => this.apply(change));
  }

  dispose(): void {
    this.unsubscribe?.();
    this.unsubscribe = null;
  }

  entityFor(object: GameObject): Entity | undefined {
    return this.entities.get(object);
  }

  /** The GameObject a picked node belongs to, walking up from mesh nodes if needed. */
  objectFor(node: GraphNode | null): GameObject | undefined {
    for (let n: GraphNode | null = node; n; n = n.parent) {
      const object = this.objects.get(n);
      if (object) return object;
    }
    return undefined;
  }

  private apply(change: SceneChange): void {
    switch (change.kind) {
      case 'object-added': {
        const parent = change.object.parent ? this.entities.get(change.object.parent) : this.root;
        if (parent) this.build(change.object, parent, this.scene?.siblingIndex(change.object));
        break;
      }
      case 'object-removed': {
        const entity = this.entities.get(change.object);
        for (const node of change.object.walk()) {
          const e = this.entities.get(node);
          if (e) this.objects.delete(e);
          this.entities.delete(node);
        }
        entity?.destroy();
        break;
      }
      case 'object-moved': {
        const entity = this.entities.get(change.object);
        const parent = change.newParent ? this.entities.get(change.newParent) : this.root;
        if (!entity || !parent) break;
        entity.reparent(parent, this.scene?.siblingIndex(change.object) ?? -1);
        applyTransform(entity, change.object.transform);
        break;
      }
      case 'object-renamed': {
        const entity = this.entities.get(change.object);
        if (entity) entity.name = change.object.name;
        break;
      }
      case 'component-added':
      case 'component-removed':
      case 'component-changed': {
        const entity = this.entities.get(change.object);
        if (!entity) break;
        if (change.component instanceof TransformComponent) {
          if (change.kind === 'component-changed' && change.source === this.ignoreSource) break;
          applyTransform(entity, change.component);
        } else if (change.component instanceof MeshRendererComponent) {
          applyMesh(entity, change.kind === 'component-removed' ? null : change.component);
        } else if (change.component instanceof CameraComponent) {
          applyCamera(entity, change.kind === 'component-removed' ? null : change.component);
        }
        break;
      }
    }
  }

  private build(object: GameObject, parent: Entity, index?: number): void {
    const entity = new Entity(object.name);
    this.entities.set(object, entity);
    this.objects.set(entity, object);
    applyTransform(entity, object.transform);
    applyMesh(entity, object.getComponent(MeshRendererComponent) ?? null);
    applyCamera(entity, object.getComponent(CameraComponent) ?? null);
    if (index !== undefined && index >= 0) parent.insertChild(entity, index);
    else parent.addChild(entity);
    for (const child of object.children) this.build(child, entity);
  }
}

function applyTransform(entity: Entity, t: TransformComponent): void {
  entity.setLocalPosition(t.position[0], t.position[1], t.position[2]);
  entity.setLocalEulerAngles(t.rotation[0], t.rotation[1], t.rotation[2]);
  entity.setLocalScale(t.scale[0], t.scale[1], t.scale[2]);
}

/**
 * Mirrors the camera settings on a PlayCanvas camera component. It stays disabled: the scene
 * view renders through the editor camera, and a scene camera must not draw over it.
 */
function applyCamera(entity: Entity, camera: CameraComponent | null): void {
  if (!camera) {
    if (entity.camera) entity.removeComponent('camera');
    return;
  }
  const settings = { fov: camera.fov, nearClip: camera.near, farClip: camera.far };
  if (entity.camera) Object.assign(entity.camera, settings);
  else entity.addComponent('camera', { ...settings, enabled: false });
}

function applyMesh(entity: Entity, mesh: MeshRendererComponent | null): void {
  const primitive = mesh ? findBuiltinMesh(mesh.mesh)?.primitive : undefined;
  if (mesh && !primitive) console.warn(`Unknown mesh "${mesh.mesh}" on "${entity.name}"`);
  if (!primitive) {
    if (entity.render) entity.removeComponent('render');
    return;
  }
  if (entity.render) entity.render.type = primitive;
  else entity.addComponent('render', { type: primitive });
}
