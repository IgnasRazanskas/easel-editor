import {
  Color,
  Layer,
  OutlineRenderer,
  RENDERSTYLE_SOLID,
  RENDERSTYLE_WIREFRAME,
  type Application,
  type CameraComponent,
  type Entity,
  type MeshInstance,
} from 'playcanvas';
import type { GameObject } from '../core/game-object';
import type { SceneSync } from './scene-sync';

const OUTLINE_COLOR = new Color(1, 0.6, 0.15);

/** Draws one screen-space outline around the combined silhouettes of the selected meshes. */
export class SelectionOutlines {
  private readonly layer = new Layer({ name: 'Selected Object Outlines' });
  private readonly renderer: OutlineRenderer;
  private meshes = new Set<MeshInstance>();
  private readonly wireframes: MeshInstance[] = [];

  constructor(
    private readonly app: Application,
    private readonly sync: SceneSync,
    private readonly overlayLayer: Layer,
  ) {
    app.scene.layers.push(this.layer);
    this.renderer = new OutlineRenderer(app, this.layer);
    this.renderer.outlineCameraEntity.enabled = false;
    app.scene.on('prerender', this.fillWireframes);
    app.scene.on('postrender', this.restoreWireframes);
  }

  update(camera: Entity, selection: readonly GameObject[]): void {
    // Read the current mesh instances: loading a mesh or undoing an edit can replace them
    // while the same GameObject stays selected.
    const entities: Entity[] = [];
    const meshes = new Set<MeshInstance>();
    for (const object of selection) {
      const entity = this.sync.entityFor(object);
      const render = entity?.render;
      if (!entity || !object.enabledInHierarchy || !render?.enabled) continue;
      entities.push(entity);
      for (const mesh of render.meshInstances) meshes.add(mesh);
    }

    if (meshes.size !== this.meshes.size || [...meshes].some((mesh) => !this.meshes.has(mesh))) {
      this.renderer.removeAllEntities();
      for (const entity of entities) this.renderer.addEntity(entity, OUTLINE_COLOR, false);
      this.meshes = meshes;
      this.renderer.outlineCameraEntity.enabled = meshes.size > 0;
    }
    if (meshes.size > 0) this.renderer.frameUpdate(camera, this.overlayLayer, false);
  }

  dispose(): void {
    this.app.scene.off('prerender', this.fillWireframes);
    this.app.scene.off('postrender', this.restoreWireframes);
    this.renderer.destroy();
    this.app.scene.layers.remove(this.layer);
  }

  // The outline pass uses filled silhouettes even when the editor camera draws wireframe edges.
  private readonly fillWireframes = (camera: CameraComponent): void => {
    if (camera.entity !== this.renderer.outlineCameraEntity) return;
    for (const mesh of this.meshes) {
      if (mesh.renderStyle !== RENDERSTYLE_WIREFRAME) continue;
      mesh.renderStyle = RENDERSTYLE_SOLID;
      this.wireframes.push(mesh);
    }
  };

  private readonly restoreWireframes = (camera: CameraComponent): void => {
    if (camera.entity !== this.renderer.outlineCameraEntity) return;
    for (const mesh of this.wireframes) mesh.renderStyle = RENDERSTYLE_WIREFRAME;
    this.wireframes.length = 0;
  };
}
