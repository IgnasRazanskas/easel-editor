import {
  Color,
  Entity,
  PROJECTION_ORTHOGRAPHIC,
  PROJECTION_PERSPECTIVE,
  RENDERSTYLE_SOLID,
  RENDERSTYLE_WIREFRAME,
  Vec4,
  type GraphNode,
  type Mesh,
} from 'playcanvas';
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
  private renderStyle: number = RENDERSTYLE_SOLID;

  /**
   * @param root Entity the scene is built under.
   * @param ignoreSource Transform changes made with this source are not applied back, because
   *   they came from the entity (the gizmo moved it).
   * @param isHidden Whether the user hid the object, or something it is inside, in the Hierarchy.
   *   Such objects draw nothing in the scene view.
   */
  constructor(
    private readonly root: Entity,
    private readonly ignoreSource: unknown,
    private readonly isHidden: (object: GameObject) => boolean = () => false,
  ) {}

  /** Draws the meshes again after objects were hidden or shown. */
  refreshVisibility(): void {
    for (const [object, entity] of this.entities) {
      if (entity.render) entity.render.enabled = this.isDrawn(object);
    }
  }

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

  /** Draws the meshes of the scene as their edges only, also those added later. */
  setWireframe(wireframe: boolean): void {
    this.renderStyle = wireframe ? RENDERSTYLE_WIREFRAME : RENDERSTYLE_SOLID;
    for (const entity of this.entities.values()) {
      if (entity.render) entity.render.renderStyle = this.renderStyle;
    }
  }

  /**
   * Calls `draw` with wireframe meshes filled in, so picking hits their faces and not just the
   * edges. Changing the render style back and forth instead would rebuild the edges every time.
   */
  drawFilled(draw: () => void): void {
    const meshes = new Set<Mesh>();
    if (this.renderStyle === RENDERSTYLE_WIREFRAME) {
      for (const entity of this.entities.values()) {
        for (const { mesh } of entity.render?.meshInstances ?? []) if (mesh) meshes.add(mesh);
      }
    }
    // What a mesh draws as its wireframe is swapped for its triangles meanwhile.
    const edges = [...meshes].map((mesh) => ({
      mesh,
      primitive: mesh.primitive[RENDERSTYLE_WIREFRAME]!,
      indexBuffer: mesh.indexBuffer[RENDERSTYLE_WIREFRAME]!,
    }));
    for (const { mesh } of edges) {
      mesh.primitive[RENDERSTYLE_WIREFRAME] = mesh.primitive[RENDERSTYLE_SOLID]!;
      mesh.indexBuffer[RENDERSTYLE_WIREFRAME] = mesh.indexBuffer[RENDERSTYLE_SOLID]!;
    }
    try {
      draw();
    } finally {
      for (const { mesh, primitive, indexBuffer } of edges) {
        mesh.primitive[RENDERSTYLE_WIREFRAME] = primitive;
        mesh.indexBuffer[RENDERSTYLE_WIREFRAME] = indexBuffer;
      }
    }
  }

  entityFor(object: GameObject): Entity | undefined {
    return this.entities.get(object);
  }

  /**
   * The objects that have an enabled Camera component, are enabled and are not hidden, with their
   * entities.
   */
  *cameras(): Generator<[GameObject, Entity]> {
    for (const [object, entity] of this.entities) {
      const isOn = object.enabledInHierarchy && object.getComponent(CameraComponent)?.enabled;
      if (entity.camera && isOn && !this.isHidden(object)) yield [object, entity];
    }
  }

  /** The objects whose meshes are drawn in the scene view, with their entities. */
  *drawnMeshes(): Generator<[GameObject, Entity]> {
    for (const [object, entity] of this.entities) {
      if (entity.render?.enabled && object.enabledInHierarchy) yield [object, entity];
    }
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
      case 'object-enabled-changed': {
        // The engine turns the children off with it, as the game does.
        const entity = this.entities.get(change.object);
        if (entity) entity.enabled = change.object.enabled;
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
          this.applyMesh(
            change.object,
            entity,
            change.kind === 'component-removed' ? null : change.component,
          );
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
    entity.enabled = object.enabled;
    applyTransform(entity, object.transform);
    this.applyMesh(object, entity, object.getComponent(MeshRendererComponent) ?? null);
    applyCamera(entity, object.getComponent(CameraComponent) ?? null);
    if (index !== undefined && index >= 0) parent.insertChild(entity, index);
    else parent.addChild(entity);
    for (const child of object.children) this.build(child, entity);
  }

  /** Whether the object's mesh is drawn: its Mesh Renderer is on and the user did not hide it. */
  private isDrawn(object: GameObject): boolean {
    return (object.getComponent(MeshRendererComponent)?.enabled ?? false) && !this.isHidden(object);
  }

  private applyMesh(object: GameObject, entity: Entity, mesh: MeshRendererComponent | null): void {
    const primitive = mesh ? findBuiltinMesh(mesh.mesh)?.primitive : undefined;
    if (mesh && !primitive) console.warn(`Unknown mesh "${mesh.mesh}" on "${entity.name}"`);
    if (!mesh || !primitive) {
      if (entity.render) entity.removeComponent('render');
      return;
    }
    if (entity.render) entity.render.type = primitive;
    else entity.addComponent('render', { type: primitive });
    entity.render!.renderStyle = this.renderStyle;
    entity.render!.enabled = mesh.enabled && !this.isHidden(object);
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
  const settings = {
    fov: camera.fov,
    nearClip: camera.near,
    farClip: camera.far,
    projection:
      camera.projection === 'orthographic' ? PROJECTION_ORTHOGRAPHIC : PROJECTION_PERSPECTIVE,
    orthoHeight: camera.orthoHeight,
    clearColor: new Color(...(camera.clearColor as [number, number, number, number])),
    clearColorBuffer: camera.getProperty('clearColorBuffer'),
    clearDepthBuffer: camera.getProperty('clearDepthBuffer'),
    clearStencilBuffer: camera.getProperty('clearStencilBuffer'),
    rect: new Vec4(...(camera.rect as [number, number, number, number])),
    priority: camera.priority,
    frustumCulling: camera.getProperty('frustumCulling'),
  };
  if (entity.camera) Object.assign(entity.camera, settings);
  else entity.addComponent('camera', { ...settings, enabled: false });
}
